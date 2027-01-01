package kr.jogic.pics;

import android.app.*;
import android.os.*;
import android.content.*;
import android.net.Uri;
import android.provider.MediaStore;
import android.webkit.*;
import android.view.*;
import android.util.Base64;
import java.net.*;
import java.io.*;
import java.util.concurrent.*;
import org.json.*;

public class Main extends Activity {
    private WebView web;
    private ValueCallback<Uri[]> picker;
    private final ExecutorService pool=Executors.newFixedThreadPool(4);
    private static final String HOME="https://pics.invalid/";
    @Override public void onCreate(Bundle b){
        super.onCreate(b);
        web=new WebView(this);
        web.setBackgroundColor(0xff101114);
        web.setOnApplyWindowInsetsListener((v,i)->{
            int bottom=i.getSystemWindowInsetBottom();
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),i.getSystemWindowInsetRight(),bottom);
            return i.consumeSystemWindowInsets();
        });
        setContentView(web);
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){
                String url=r.getUrl().toString();
                if(url.equals(HOME)||url.equals(HOME+"editor.js")){
                    boolean js=url.endsWith(".js");
                    try{return new WebResourceResponse(js?"application/javascript":"text/html","UTF-8",
                        getAssets().open(js?"editor.js":"index.html"));}catch(IOException ignored){}
                }
                return new WebResourceResponse("text/plain","UTF-8",null);
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> c,FileChooserParams p){
                if(picker!=null)picker.onReceiveValue(null);
                picker=c;
                boolean photo=java.util.Arrays.toString(p.getAcceptTypes()).contains("image");
                Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(photo?"image/*":"*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,!photo);
                try{startActivityForResult(pick,1);}catch(Exception e){c.onReceiveValue(null);picker=null;}
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(),"Pics");
        web.loadUrl(HOME);
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(picker==null)return;
        Uri[] files=null;
        if(result==RESULT_OK && data!=null){
            ClipData clip=data.getClipData();
            if(clip!=null){
                files=new Uri[clip.getItemCount()];
                for(int i=0;i<files.length;i++)files[i]=clip.getItemAt(i).getUri();
            }else if(data.getData()!=null)files=new Uri[]{data.getData()};
        }
        picker.onReceiveValue(files);
        picker=null;
    }
    private byte[] fetch(String url,int limit)throws Exception{
        HttpURLConnection h=(HttpURLConnection)new URL(url).openConnection();
        h.setConnectTimeout(9000);
        h.setReadTimeout(15000);
        try(InputStream in=h.getInputStream(); ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[8192];
            int n;
            while((n=in.read(buf))!=-1){
                if(out.size()+n>limit)throw new IOException();
                out.write(buf,0,n);
            }
            return out.toByteArray();
        }finally{h.disconnect();}
    }
    private void reply(int id,String value){
        runOnUiThread(()->{if(!isDestroyed())web.evaluateJavascript("answer("+id+","+JSONObject.quote(value)+")",null);});
    }
    class Bridge {
        @JavascriptInterface public void request(int id,String action,String value){
            pool.execute(()->{
                try{
                    if(action.equals("song")||action.equals("album")){
                        String url="https://itunes.apple.com/search?country=US&media=music&limit=24&entity="+action+"&term="+URLEncoder.encode(value,"UTF-8");
                        JSONArray rows=new JSONObject(new String(fetch(url,2000000),"UTF-8")).getJSONArray("results");
                        JSONArray list=new JSONArray();
                        for(int i=0;i<rows.length();i++){
                            JSONObject r=rows.getJSONObject(i);
                            if(r.has("artworkUrl100"))list.put(new JSONObject().put("art",r.getString("artworkUrl100"))
                                .put("title",r.optString("trackName",r.optString("collectionName"))).put("artist",r.optString("artistName")));
                        }
                        reply(id,list.toString());
                    }else if(action.equals("art")||action.equals("thumb")){
                        URL u=new URL(value);
                        if(!"https".equals(u.getProtocol())||!u.getHost().endsWith(".mzstatic.com"))throw new IOException();
                        byte[] img;
                        if(action.equals("thumb"))img=fetch(value,500000);
                        else try{img=fetch(value.replace("100x100","1500x1500"),9000000);}
                        catch(IOException e){img=fetch(value.replace("100x100","600x600"),5000000);}
                        reply(id,"data:image/jpeg;base64,"+Base64.encodeToString(img,Base64.NO_WRAP));
                    }else if(action.equals("jpg")||action.equals("png")){
                        ContentValues cv=new ContentValues();
                        cv.put("_display_name","Pics_"+System.currentTimeMillis()+"."+action);
                        cv.put("mime_type",action.equals("jpg")?"image/jpeg":"image/png");
                        cv.put("relative_path","Pictures/Pics");
                        cv.put("is_pending",1);
                        ContentResolver cr=getContentResolver();
                        Uri dest=cr.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,cv);
                        if(dest==null)throw new IOException();
                        try{
                            try(OutputStream out=cr.openOutputStream(dest)){out.write(Base64.decode(value,Base64.DEFAULT));}
                            cv.clear();cv.put("is_pending",0);
                            if(cr.update(dest,cv,null,null)==0)throw new IOException();
                        }catch(Exception e){cr.delete(dest,null,null);throw e;}
                        reply(id,"ok");
                    }else reply(id,"");
                }catch(Exception e){reply(id,"");}
            });
        }
    }
    @Override public void onBackPressed(){web.evaluateJavascript("window.back&&back()",v->{if(!"true".equals(v))moveTaskToBack(true);});}
    @Override protected void onDestroy(){pool.shutdownNow();web.destroy();super.onDestroy();}
}
