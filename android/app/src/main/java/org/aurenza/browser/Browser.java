// SPDX-License-Identifier: MPL-2.0
package org.aurenza.browser;

import android.app.*;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.*;
import android.view.inputmethod.*;
import android.widget.*;
import org.mozilla.geckoview.*;
import java.util.*;

public final class Browser extends Activity {
    private static GeckoRuntime runtime;
    private final ArrayList<Tab> tabs=new ArrayList<>();
    private Tab current;
    private GeckoView web;
    private EditText input;
    private LinearLayout top,bottom,list;
    private HorizontalScrollView strip;
    private Button back,forward,count;
    private boolean fullscreen;
    private int dp(int n){return Math.round(getResources().getDisplayMetrics().density*n);}
    private LinearLayout row(){
        LinearLayout r=new LinearLayout(this);
        r.setGravity(Gravity.CENTER_VERTICAL);
        r.setBackgroundColor(Color.rgb(15,42,62));
        return r;
    }
    private Button action(LinearLayout bar,String text,String description,Runnable task){
        Button b=new Button(this);
        b.setAllCaps(false);
        b.setText(text);b.setTextColor(Color.WHITE);b.setTextSize(16);
        b.setContentDescription(description);
        b.setMinWidth(0);b.setMinimumWidth(dp(48));b.setPadding(dp(8),0,dp(8),0);
        b.setBackgroundResource(android.R.drawable.list_selector_background);
        b.setOnClickListener(v->task.run());
        bar.addView(b,-2,dp(50));return b;
    }
    private final class Tab implements GeckoSession.NavigationDelegate,GeckoSession.ContentDelegate {
        final GeckoSession session;
        boolean prev,next,desktop;
        String url="";
        Tab(){
            session=new GeckoSession(new GeckoSessionSettings.Builder().useTrackingProtection(true).build());
            session.setNavigationDelegate(this);session.setContentDelegate(this);
            session.open(runtime);
        }
        public void onLocationChange(GeckoSession s,String value,List<GeckoSession.PermissionDelegate.ContentPermission> p,Boolean gesture){
            url=value==null||value.equals("about:blank")?"":value;
            if(this==current){input.setText(url);render();}
        }
        public void onCanGoBack(GeckoSession s,boolean value){prev=value;if(this==current)back.setEnabled(value);}
        public void onCanGoForward(GeckoSession s,boolean value){next=value;if(this==current)forward.setEnabled(value);}
        public void onFullScreen(GeckoSession s,boolean active){if(this==current){fullscreen=active;render();}}
        String label(){
            String host=Uri.parse(url).getHost();
            return host==null?"新标签页":host;
        }
    }
    private void render(){
        boolean hide=fullscreen||isInPictureInPictureMode();
        top.setVisibility(hide?View.GONE:View.VISIBLE);bottom.setVisibility(hide?View.GONE:View.VISIBLE);
        getWindow().getDecorView().setSystemUiVisibility(hide?
            View.SYSTEM_UI_FLAG_FULLSCREEN|View.SYSTEM_UI_FLAG_HIDE_NAVIGATION|View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY:0);
        strip.setVisibility(!hide&&getResources().getConfiguration().screenWidthDp>=600?View.VISIBLE:View.GONE);
        list.removeAllViews();
        if(current==null)return;
        count.setText(String.valueOf(tabs.size()));back.setEnabled(current.prev);forward.setEnabled(current.next);
        if(strip.getVisibility()==View.VISIBLE)for(Tab t:tabs){
            Button item=action(list,t.label(),t.label(),()->select(t));
            item.setMaxWidth(dp(186));item.setSingleLine();item.setEllipsize(android.text.TextUtils.TruncateAt.END);
            if(t==current)item.setBackgroundColor(Color.rgb(7,105,131));
        }
    }
    private void select(Tab t){
        if(current!=t){
            if(current!=null){current.session.setActive(false);web.releaseSession();}
            current=t;web.setSession(t.session);t.session.setActive(true);
        }
        input.setText(t.url);web.requestFocus();render();
    }
    private void add(){
        Tab t=new Tab();tabs.add(t);select(t);input.requestFocus();
    }
    private void close(){
        Tab old=current;int index=tabs.indexOf(old);tabs.remove(old);
        if(tabs.isEmpty())add();else select(tabs.get(Math.min(index,tabs.size()-1)));
        old.session.close();
    }
    private void navigate(){
        String text=input.getText().toString().trim();
        if(text.isEmpty())return;
        String url=text;
        if(!text.matches("(?i)^https?://.*")){
            if(text.matches("[^\\s:/]+\\.[^\\s:/]+(:[0-9]+)?(/\\S*)?"))url="https://"+text;
            else if(text.matches("^[\\w+.-]+:.*")){input.setError("仅支持 HTTP 和 HTTPS");return;}
            else url="https://duckduckgo.com/?q="+Uri.encode(text);
        }
        Uri u=Uri.parse(url);
        if(u.getHost()==null||u.getUserInfo()!=null||url.contains("\\")){input.setError("请检查网址");return;}
        ((InputMethodManager)getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(input.getWindowToken(),0);
        web.requestFocus();current.session.loadUri(url);
    }
    private void menu(){
        String[] labels={current.desktop?"移动网站":"桌面网站","关闭当前标签页"};
        new AlertDialog.Builder(this).setItems(labels,(dlg,i)->{
            if(i==1){close();return;}
            current.desktop=!current.desktop;
            GeckoSessionSettings s=current.session.getSettings();
            s.setUserAgentMode(current.desktop?GeckoSessionSettings.USER_AGENT_MODE_DESKTOP:GeckoSessionSettings.USER_AGENT_MODE_MOBILE);
            s.setViewportMode(current.desktop?GeckoSessionSettings.VIEWPORT_MODE_DESKTOP:GeckoSessionSettings.VIEWPORT_MODE_MOBILE);
            current.session.reload();
        }).show();
    }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        if(runtime==null)runtime=GeckoRuntime.create(getApplicationContext(),new GeckoRuntimeSettings.Builder().aboutConfigEnabled(false).build());
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);
        root.setOnApplyWindowInsetsListener((v,i)->{
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());return i;});
        strip=new HorizontalScrollView(this);list=row();strip.addView(list);root.addView(strip,-1,-2);
        top=row();root.addView(top,-1,-2);
        input=new EditText(this);input.setSingleLine();input.setHint("DuckDuckGo 或网址");input.setTextColor(Color.WHITE);
        input.setHintTextColor(0xffbdcddc);input.setSelectAllOnFocus(true);input.setImeOptions(EditorInfo.IME_ACTION_GO);
        input.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);
        input.setOnEditorActionListener((v,a,e)->{navigate();return true;});
        top.addView(input,new LinearLayout.LayoutParams(0,dp(52),1));
        action(top,"→","访问",this::navigate);
        web=new GeckoView(this);root.addView(web,new LinearLayout.LayoutParams(-1,0,1));
        bottom=row();root.addView(bottom,-1,-2);
        back=action(bottom,"‹","后退",()->current.session.goBack());
        forward=action(bottom,"›","前进",()->current.session.goForward());
        action(bottom,"↻","刷新",()->current.session.reload());
        action(bottom,"+","新建标签页",this::add);
        count=action(bottom,"1","切换标签页",()->new AlertDialog.Builder(this).setTitle("标签页")
            .setItems(tabs.stream().map(Tab::label).toArray(String[]::new),(d,i)->select(tabs.get(i))).show());
        action(bottom,"⋮","选项",this::menu);
        setContentView(root);add();
    }
    @Override public void onBackPressed(){
        if(fullscreen)current.session.exitFullScreen();
        else if(current.prev)current.session.goBack();
        else if(tabs.size()>1)close();
        else super.onBackPressed();
    }
    @Override public void onConfigurationChanged(Configuration c){super.onConfigurationChanged(c);render();}
    @Override protected void onUserLeaveHint(){
        if(fullscreen&&getPackageManager().hasSystemFeature("android.software.picture_in_picture"))
            try{enterPictureInPictureMode(new PictureInPictureParams.Builder().build());}catch(IllegalStateException ignored){}
    }
    @Override public void onPictureInPictureModeChanged(boolean pip,Configuration c){super.onPictureInPictureModeChanged(pip,c);render();}
    @Override protected void onDestroy(){
        web.releaseSession();for(Tab t:tabs)t.session.close();super.onDestroy();
    }
}
