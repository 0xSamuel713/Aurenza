// SPDX-License-Identifier: MPL-2.0
package org.aurenza.browser;

import android.app.*;
import android.content.*;
import android.content.res.Configuration;
import android.graphics.*;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextUtils;
import android.view.*;
import android.view.inputmethod.*;
import android.widget.*;
import org.mozilla.geckoview.*;
import org.json.JSONObject;
import org.json.JSONArray;
import java.util.*;
import static org.aurenza.browser.Glyph.Icon;

public final class Browser extends Controls {
    private static GeckoRuntime runtime;
    private static VideoShield videoShield;
    private static FilterLists filterLists;
    private final ArrayList<Tab> tabs=new ArrayList<>();
    private Tab current;
    private GeckoView web;
    private FrameLayout root;
    private ScrollView suggestions;
    private LinearLayout matches;
    private LinearLayout stack,top,bottom,strip,tabList;
    private HorizontalScrollView tabScroller;
    private EditText input;
    private TextView address;
    private ProgressBar loading;
    private Glyph back,forward,counter,refresh;
    private View start;
    private boolean fullscreen,editing;
    private Runnable unregisterBack;
    private SharedPreferences prefs;
    private int wallpaper;
    private long blocks;
    private final androidx.activity.OnBackPressedCallback legacyBack=new androidx.activity.OnBackPressedCallback(false){
        @Override public void handleOnBackPressed(){handleBack();}
    };
    private void updateBack(){
        // From the last home page let Android leave the app, even if a page is behind it.
        boolean needed=editing||fullscreen||tabs.size()>1||!current.home;
        // Physical keys can still use ComponentActivity's dispatcher on API 33+.
        legacyBack.setEnabled(needed);
        if(Build.VERSION.SDK_INT<33)return;
        if(needed&&unregisterBack==null){
            android.window.OnBackInvokedCallback callback=this::handleBack;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,callback);
            unregisterBack=()->getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(callback);
        }else if(!needed&&unregisterBack!=null){
            unregisterBack.run();unregisterBack=null;
        }
    }
    private void updatePip(){
        if(Build.VERSION.SDK_INT<31||!getPackageManager().hasSystemFeature("android.software.picture_in_picture"))return;
        Rect bounds=new Rect();
        if(!web.getGlobalVisibleRect(bounds))return;
        setPictureInPictureParams(new PictureInPictureParams.Builder().setSourceRectHint(bounds)
                .setAutoEnterEnabled(fullscreen).build());
    }
    final class Tab implements GeckoSession.NavigationDelegate, GeckoSession.ContentDelegate,
            GeckoSession.ProgressDelegate, ContentBlocking.Delegate {
        final GeckoSession session;
        final boolean incognito;
        boolean prev,next,desktop,home=true,busy;
        int progress,blocked;
        String url="",title="";
        Tab(boolean privateMode){
            incognito=privateMode;
            session=new GeckoSession(new GeckoSessionSettings.Builder().useTrackingProtection(true)
                    .usePrivateMode(privateMode).build());
            session.setNavigationDelegate(this);session.setContentDelegate(this);
            session.setProgressDelegate(this);session.setContentBlockingDelegate(this);
            session.open(runtime);
        }
        @Override public void onLocationChange(GeckoSession s,String value,List<GeckoSession.PermissionDelegate.ContentPermission> p,Boolean gesture){
            url=value==null||value.equals("about:blank")?"":value;
            if(this==current&&!editing)syncPage();
            syncTabs();
        }
        @Override public void onTitleChange(GeckoSession s,String value){
            title=value==null?"":value;syncTabs();
        }
        @Override public void onCanGoBack(GeckoSession s,boolean value){prev=value;if(this==current)syncPage();}
        @Override public void onCanGoForward(GeckoSession s,boolean value){next=value;if(this==current)syncPage();}
        @Override public void onFullScreen(GeckoSession s,boolean active){
            if(this==current){fullscreen=active;render();updatePip();}
        }
        @Override public void onContextMenu(GeckoSession session,int x,int y,ContextElement element){
            if(this!=current||home||editing||element.linkUri==null)return;
            String link=destination(element.linkUri,false);
            if(link==null||!link.equals(element.linkUri))return;
            Sheet menu=new Sheet("链接");
            menu.note(Uri.parse(link).getHost());
            if(!incognito)menu.item(Icon.PLUS,"在新标签页打开",()->{add(false);open(link);});
            menu.item(Icon.PRIVATE,"在无痕标签页打开",()->{add(true);open(link);});
            menu.item(Icon.COPY,"复制链接",()->copyLink(link));
            menu.show();
        }
        @Override public void onContentBlocked(GeckoSession s,ContentBlocking.BlockEvent event){
            blocked++;
            if(!incognito)blocks++;
        }
        @Override public void onPageStart(GeckoSession s,String value){
            busy=true;progress=4;title="";
            if(this==current)syncPage();
        }
        @Override public void onPageStop(GeckoSession s,boolean success){busy=false;if(this==current)syncPage();}
        @Override public void onProgressChange(GeckoSession s,int value){
            progress=value;
            if(this==current)loading.setProgress(value);
        }
        String name(){
            if(home)return incognito?"无痕标签页":"新标签页";
            if(!title.isEmpty())return title;
            if(url.equals("about:license"))return "Gecko 许可";
            String host=Uri.parse(url).getHost();
            return host==null?"正在加载…":host;
        }
    }
    private boolean landing(){return current.home&&!editing;}
    private void add(boolean privateMode){
        Tab t=new Tab(privateMode);tabs.add(t);select(t);
    }
    private void select(Tab t){
        leaveEdit();
        if(current!=t){
            if(current!=null){current.session.setActive(false);web.releaseSession();}
            current=t;web.setSession(t.session);
        }
        if(t.incognito)getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        render();
    }
    private void close(Tab old){
        int index=tabs.indexOf(old);
        if(index<0)return;
        tabs.remove(index);
        if(tabs.isEmpty())add(false);
        else if(old==current)select(tabs.get(Math.min(index,tabs.size()-1)));
        else {syncTabs();syncPage();}
        old.session.close();
    }
    private void home(){
        leaveEdit();
        current.home=true;
        render();
    }
    private void backward(){
        if(editing){leaveEdit();render();}
        else if(current.home&&!current.url.isEmpty()){current.home=false;render();}
        else if(current.prev)current.session.goBack();
        else if(!current.home)home();
        else if(tabs.size()>1)close(current);
    }
    private void handleBack(){
        if(fullscreen)current.session.exitFullScreen();
        else if(current.home&&!editing){
            if(tabs.size()>1)close(current);
        }else backward();
    }
    private String destination(String raw,boolean search){
        String value=raw.trim();
        if(value.isEmpty())return null;
        if(!value.matches("(?i)^https?://.*")){
            if(value.matches("[^\\s:/]+\\.[^\\s:/]+(:[0-9]+)?([/?#]\\S*)?"))value="https://"+value;
            else if(!search||value.matches("^[\\w+.-]+:.*"))return null;
            else return "https://duckduckgo.com/?q="+Uri.encode(value);
        }
        Uri u=Uri.parse(value);
        return !TextUtils.isEmpty(u.getHost())&&u.getUserInfo()==null&&!value.contains("\\")&&!value.matches(".*\\s.*")?value:null;
    }
    private void navigate(String value){
        String url=destination(value,true);
        if(url==null){input.setError("请输入有效的 HTTP 或 HTTPS 网址");return;}
        open(url);
    }
    private void open(String url){
        leaveEdit();current.home=false;
        current.url=url;current.busy=true;current.progress=3;
        render();current.session.loadUri(url);
    }
    private InputMethodManager keyboard(){return (InputMethodManager)getSystemService(INPUT_METHOD_SERVICE);}
    private void leaveEdit(){
        if(!editing)return;
        editing=false;
        keyboard().hideSoftInputFromWindow(input.getWindowToken(),0);
        input.clearFocus();
    }
    private void edit(){
        if(editing)return;
        editing=true;render();
        input.setText(current.home?"":current.url);input.requestFocus();input.selectAll();
        input.post(()->{if(editing)keyboard().showSoftInput(input,InputMethodManager.SHOW_IMPLICIT);});
    }
    private void suggestion(Icon icon,String title,String info,Runnable action){
        LinearLayout line=box(false);
        line.addView(new Glyph(this,icon,accent,21),dp(50),-1);
        LinearLayout labels=box(true);labels.setGravity(Gravity.CENTER_VERTICAL);
        labels.addView(label(title,16,text,true),-1,-2);
        gap(labels,2);labels.addView(label(info,12,secondary,false),-1,-2);
        grow(line,labels,-1);
        line.addView(new Glyph(this,Icon.FORWARD,secondary,16),dp(40),-1);
        touch(line,title+" "+info,action,0,16,0);
        matches.addView(line,-1,dp(61));
    }
    private void suggest(){
        matches.removeAllViews();
        String term=input.getText().toString().trim();
        String filter=term.toLowerCase(Locale.ROOT);
        TextView heading=label(term.isEmpty()?"快捷访问":"搜索与访问",13,secondary,true);
        heading.setPadding(dp(17),0,0,0);matches.addView(heading,-1,dp(38));
        if(!term.isEmpty()){
            boolean direct=destination(term,false)!=null;
            suggestion(direct?Icon.LINK:Icon.SEARCH,term,direct?"访问网址":"使用 DuckDuckGo 搜索",()->navigate(term));
        }
        for(int i=0;i<defaults.length;i++){
            String name=site(i,false),url=site(i,true);
            if(!url.isEmpty()&&(name+" "+url).toLowerCase(Locale.ROOT).contains(filter))
                suggestion(Icon.BOOKMARK,name,Uri.parse(url).getHost(),()->open(url));
        }
        for(Tab t:tabs){
            if(t==current||t.incognito!=current.incognito||t.home)continue;
            if((t.name()+" "+t.url).toLowerCase(Locale.ROOT).contains(filter))
                suggestion(Icon.TABS,t.name(),"切换到已打开的标签页",()->select(t));
        }
        if(term.isEmpty()){
            TextView tip=paragraph("默认使用 DuckDuckGo。输入时只匹配本机的快捷方式和标签页。");
            tip.setPadding(dp(16),dp(16),dp(16),dp(12));matches.addView(tip,-1,-2);
        }
    }
    private void putChrome(){
        palette(current.incognito);
        boolean landing=landing();
        root.setBackgroundColor(landing?Color.TRANSPARENT:bar);
        if(start!=null){root.removeView(start);start=null;}
        if(landing){
            start=startPage();root.addView(start,0,new FrameLayout.LayoutParams(-1,-1));
        }
        boolean tablet=wide;
        boolean appDark=landing||dark;
        int icon=landing?WHITE:text;
        int bg=landing?0:bar;
        strip.removeAllViews();top.removeAllViews();bottom.removeAllViews();
        suggestions.setVisibility(editing?View.VISIBLE:View.GONE);
        if(!editing)matches.removeAllViews();
        int margin=Math.max(dp(8),dp((width()-650)/2));
        suggestions.setPadding(margin,dp(4),margin,0);
        suggestions.setBackgroundColor(bar);
        strip.setBackgroundColor(bg);top.setBackgroundColor(bg);bottom.setBackgroundColor(bg);
        if(tablet){
            strip.setPadding(dp(12),0,dp(12),0);
            tabScroller=new HorizontalScrollView(this);tabScroller.setHorizontalScrollBarEnabled(false);
            tabList=box(false);tabScroller.addView(tabList,-2,-1);grow(strip,tabScroller,dp(50));
            button(strip,Icon.PLUS,"新建标签页",()->add(current.incognito),icon);
            counter=button(strip,Icon.TABS,"标签页",this::switcher,icon);
            button(strip,Icon.MENU,"菜单",this::menu,icon);
        }
        top.setPadding(dp(wide?12:6),dp(4),dp(wide?12:6),dp(4));
        if(tablet){
            back=button(top,Icon.BACK,editing?"取消编辑":"后退",this::backward,text);
            forward=button(top,Icon.FORWARD,"前进",()->current.session.goForward(),text);
            button(top,Icon.HOME,"主页",this::home,text);gap(top,6);
        }else if(!editing)button(top,Icon.HOME,"主页",this::home,text);
        if(editing&&!tablet)button(top,Icon.BACK,"取消编辑",this::backward,text);
        LinearLayout pill=box(false);pill.setBackground(shape(soft,26,0));grow(top,pill,dp(48));
        if(editing){
            gap(pill,14);
            input=new EditText(this);input.setTextSize(16);input.setSingleLine(true);input.setTextColor(text);
            input.setBackground(null);input.setHint("搜索或输入网址");input.setHintTextColor(secondary);
            input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
            input.setImeOptions(EditorInfo.IME_ACTION_GO|EditorInfo.IME_FLAG_NO_EXTRACT_UI
                    |(current.incognito?EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING:0));
            input.setOnEditorActionListener((v,a,e)->{
                if(a==EditorInfo.IME_ACTION_GO||e!=null&&e.getKeyCode()==KeyEvent.KEYCODE_ENTER&&e.getAction()==KeyEvent.ACTION_DOWN)
                    navigate(input.getText().toString());
                return true;
            });
            grow(pill,input,-1);button(pill,Icon.CLOSE,"清空",()->input.setText(""),secondary);
            button(top,Icon.GO,"访问",()->navigate(input.getText().toString()),accent);
            input.addTextChangedListener(new android.text.TextWatcher(){
                public void beforeTextChanged(CharSequence t,int start,int count,int after){}
                public void onTextChanged(CharSequence t,int start,int before,int count){}
                public void afterTextChanged(android.text.Editable value){if(editing)suggest();}
            });
        }else{
            button(pill,current.incognito?Icon.PRIVATE:Icon.SHIELD,"隐私防护",this::protection,accent);
            address=label("",15,text,false);address.setTextDirection(View.TEXT_DIRECTION_LTR);
            address.setEllipsize(TextUtils.TruncateAt.START);grow(pill,address,-1);
            touch(address,"编辑网址",this::edit,0,14,0);
            refresh=button(pill,current.busy?Icon.CLOSE:Icon.RELOAD,current.busy?"停止":"刷新",()->{
                if(current.busy)current.session.stop();else current.session.reload();
            },secondary);
            if(wide&&isWeb())button(top,Icon.SHARE,"分享",this::share,secondary);
        }
        if(!tablet){
            bottom.setGravity(Gravity.CENTER);
            bottom.setPadding(dp(12),0,dp(12),0);
            back=button(bottom,Icon.BACK,"后退",this::backward,icon);
            forward=button(bottom,Icon.FORWARD,"前进",()->current.session.goForward(),icon);
            Glyph plus=button(bottom,Icon.PLUS,"新建标签页",()->add(current.incognito),landing?INK:accent);
            touch(plus,"新建标签页",()->add(current.incognito),landing?MINT:soft,18,0);
            plus.setOnLongClickListener(v->{add(true);return true;});
            counter=button(bottom,Icon.TABS,"标签页",this::switcher,icon);
            button(bottom,Icon.MENU,"菜单",this::menu,icon);
            for(int i=3;i>=0;i--)bottom.addView(new Space(this),i+1,new LinearLayout.LayoutParams(0,1,1));
        }
        updateBars(appDark);
    }
    private final String[][] defaults={{"YouTube","https://www.youtube.com/"},{"GitHub","https://github.com/"},{"维基百科","https://zh.wikipedia.org/"},{"",""},{"",""},{"",""}};
    private String site(int index,boolean url){
        return prefs.getString((url?"url":"name")+index,defaults[index][url?1:0]);
    }
    private int edgeTop,edgeBottom,edgeLeft,edgeRight;
    private LinearLayout homeBody,quick;
    private View startPage(){
        FrameLayout frame=new FrameLayout(this);
        frame.addView(new Scenery(this,current.incognito?2:wallpaper),-1,-1);
        homeBody=box(true);
        LinearLayout header=box(false);
        int pad=wide?30:20;
        header.setPadding(dp(pad),0,dp(pad-2),0);
        if(current.incognito)header.addView(new Glyph(this,Icon.PRIVATE,WHITE,32),dp(36),dp(36));
        else header.addView(logo(36));
        gap(header,10);
        TextView name=label(current.incognito?"无痕浏览":"Aurenza",23,WHITE,true);
        name.setLetterSpacing(-.025f);grow(header,name,dp(48));
        Glyph customize=button(header,Icon.TUNE,"自定义主页",this::customize,WHITE);
        touch(customize,"自定义主页",this::customize,0x20ffffff,24,0x33ffffff);
        homeBody.addView(header,-1,-2);
        View spacer=new Space(this);homeBody.addView(spacer,new LinearLayout.LayoutParams(-1,0,1));
        quick=box(true);
        LinearLayout search=box(false);
        touch(search,"DuckDuckGo 搜索或输入网址",this::edit,0xf9ffffff,31,0x99ffffff);
        search.setElevation(dp(3));gap(search,17);
        search.addView(new Glyph(this,Icon.SEARCH,0xff435673,22),dp(24),-1);
        gap(search,11);grow(search,label("搜索或输入网址",16,0xff52627a,false),-1);
        View line=new View(this);line.setBackgroundColor(0x2675869c);search.addView(line,dp(1),dp(23));
        gap(search,4);
        button(search,Icon.SHIELD,"隐私防护",this::protection,0xff008773);gap(search,5);
        quick.addView(search,-1,dp(56));
        gap(quick,22);
        LinearLayout row=box(false);row.setGravity(Gravity.CENTER);
        int total=0;
        int limit=wide?6:4;
        for(int i=0;i<limit;i++)if(!site(i,true).isEmpty())total++;
        int columns=Math.min(wide?6:4,total+1);
        int first=-1;
        for(int i=0;i<limit;i++){
            if(site(i,true).isEmpty()){if(first==-1)first=i;continue;}
            if(row.getChildCount()<limit)shortcut(row,i);
        }
        if(row.getChildCount()<limit&&first>=0)shortcut(row,first);
        quick.addView(row,Math.min(dp(columns*92),dp(width()-36)),-2);
        gap(quick,24);
        LinearLayout privacy=box(false);
        touch(privacy,"查看隐私防护",this::protection,0x15090f22,22,0);
        privacy.addView(new Glyph(this,Icon.SHIELD,MINT,17),dp(26),-1);
        long n=current.incognito?current.blocked:blocks;
        privacy.addView(label(n==0?"跟踪保护已开启":"已拦截 "+n+" 次跟踪与内容请求",13,0xffdceaf9,false));
        privacy.addView(new Glyph(this,Icon.FORWARD,0xbce4eeff,13),dp(23),-1);
        quick.addView(privacy,-2,dp(48));
        homeBody.addView(quick,Math.min(dp(590),dp(width()-40)),-2);
        frame.addView(homeBody,-1,-1);
        layoutHome();
        return frame;
    }
    private void layoutHome(){
        if(!landing()||homeBody==null)return;
        int h=getResources().getConfiguration().screenHeightDp;
        boolean compact=h<570;
        homeBody.setPadding(edgeLeft,edgeTop+dp((wide?50:0)+(compact?0:14)),edgeRight,edgeBottom+dp(wide?(compact?8:40):78));
        // Keep the address control and tab actions accessible in short landscape windows.
        for(int i=1;i<quick.getChildCount();i++)quick.getChildAt(i).setVisibility(
                (compact&&(i>=3||h<375))?View.GONE:View.VISIBLE);
        homeBody.getChildAt(0).setVisibility(h<285?View.GONE:View.VISIBLE);
    }
    private void shortcut(LinearLayout row,int i){
        String url=site(i,true),name=url.isEmpty()?"添加":site(i,false);
        LinearLayout item=box(true);
        int size=width()<350?46:52;
        FrameLayout icon=new FrameLayout(this);item.addView(icon,dp(size),dp(size));
        boolean youtube=url.equals(defaults[0][1]),github=url.equals(defaults[1][1]),wiki=url.equals(defaults[2][1]);
        int background=url.isEmpty()?0x2effffff:github?0xff202837:0xfff7faff;
        icon.setBackground(shape(background,17,0x50ffffff));
        if(youtube){
            Glyph play=new Glyph(this,Icon.PLAY,WHITE,17);play.setBackground(shape(0xfff12842,7,0));
            icon.addView(play,new FrameLayout.LayoutParams(dp(32),dp(23),Gravity.CENTER));
        }else if(github||url.isEmpty()){
            icon.addView(new Glyph(this,github?Icon.CODE:Icon.PLUS,WHITE,github?26:24),-1,-1);
        }else{
            TextView letter=label(wiki?"W":name.substring(0,name.offsetByCodePoints(0,1)).toUpperCase(Locale.ROOT),25,INK,true);
            if(wiki)letter.setTypeface(Typeface.SERIF);
            letter.setGravity(Gravity.CENTER);icon.addView(letter,-1,-1);
        }
        gap(item,7);TextView title=label(name,12,WHITE,true);title.setGravity(Gravity.CENTER);
        title.setShadowLayer(dp(3),0,1,0x9d000000);item.addView(title,-1,dp(21));
        touch(item,name,()->{if(url.isEmpty())editSite(i);else open(url);},0,18,0);
        item.setOnLongClickListener(v->{editSite(i);return true;});
        grow(row,item,-2);
    }
    private void editSite(int index){
        Sheet s=new Sheet("编辑快捷方式");
        EditText name=new EditText(this),url=new EditText(this);
        for(EditText e:new EditText[]{name,url}){
            e.setSingleLine();e.setTextColor(text);e.setHintTextColor(secondary);e.setTextSize(15);
            e.setBackground(shape(soft,15,0));e.setPadding(dp(16),0,dp(16),0);
            s.body.addView(e,-1,dp(50));gap(s.body,10);
        }
        name.setHint("名称");name.setText(site(index,false));
        name.setFilters(new InputFilter[]{new InputFilter.LengthFilter(28)});
        url.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);url.setHint("https://");url.setText(site(index,true));
        if(site(index,true).isEmpty()&&!current.home&&!current.incognito){
            name.setText(current.name());url.setText(current.url);
        }
        LinearLayout save=s.item(Icon.CHECK,"保存",()->{});
        save.setOnClickListener(v->{
            String link=destination(url.getText().toString(),false);
            if(link==null){url.setError("请填写 HTTP 或 HTTPS 网址");return;}
            String label=name.getText().toString().trim();
            prefs.edit().putString("name"+index,label.isEmpty()?Uri.parse(link).getHost():label)
                    .putString("url"+index,link).apply();
            s.dialog.dismiss();render();
        });
        if(!site(index,true).isEmpty())s.item(Icon.CLOSE,"移除快捷方式",()->{
            prefs.edit().putString("name"+index,"").putString("url"+index,"").apply();render();
        });
        s.show();
    }
    private void customize(){
        Sheet s=new Sheet("自定义主页");
        s.note(current.incognito?"无痕标签页使用独立的星夜背景。":"选择背景");
        if(!current.incognito){
            LinearLayout colors=box(false);
            String[] names={"日落","海湾","星夜"};
            for(int i=0;i<3;i++){
                int index=i;LinearLayout choice=box(true);grow(colors,choice,-2);
                Scenery scene=new Scenery(this,i);scene.setBackground(shape(soft,16,0));scene.setClipToOutline(true);
                choice.addView(scene,-1,dp(88));choice.setPadding(dp(4),dp(4),dp(4),0);
                TextView title=label((i==wallpaper?"✓  ":"")+names[i],14,i==wallpaper?accent:text,true);
                title.setGravity(Gravity.CENTER);choice.addView(title,-1,dp(38));
                touch(choice,names[i],()->{wallpaper=index;prefs.edit().putInt("wallpaper",index).apply();s.dialog.dismiss();render();},0,16,0);
            }
            s.body.addView(colors,-1,-2);
        }
        s.note("长按主页图标可以编辑或移除快捷方式。修改会保存在本机。");
        int free=-1;
        for(int i=0;i<(wide?6:4);i++){
            int index=i;
            if(site(i,true).isEmpty()){if(free==-1)free=i;continue;}
            s.item(Icon.LINK,site(i,false),()->editSite(index));
        }
        int firstFree=free;
        if(free!=-1)s.item(Icon.PLUS,"添加快捷方式",()->editSite(firstFree));
        s.show();
    }
    private void syncTabs(){
        if(current==null||counter==null)return;
        counter.count=tabs.size();counter.invalidate();
        counter.setContentDescription("标签页，"+tabs.size()+" 个");
        if(!wide||tabList==null)return;
        tabList.removeAllViews();
        int tint=landing()?WHITE:text;
        for(Tab t:tabs){
            boolean selected=t==current;
            LinearLayout chip=box(false);
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(dp(Math.max(144,Math.min(202,(width()-186)/tabs.size()))),dp(44));
            lp.rightMargin=dp(5);tabList.addView(chip,lp);
            String tabTitle=t.incognito&&!current.incognito?"无痕标签页":t.name();
            touch(chip,tabTitle,()->select(t),selected?(landing()?0x30ffffff:soft):0,15,selected&&landing()?0x30ffffff:0);
            chip.setSelected(selected);gap(chip,10);
            chip.addView(new Glyph(this,t.incognito?Icon.PRIVATE:t.home?Icon.HOME:Icon.PAGE,tint,18),dp(20),-1);
            gap(chip,8);
            grow(chip,label(tabTitle,14,tint,selected),-1);
            Glyph x=new Glyph(this,Icon.CLOSE,tint,16);touch(x,"关闭 "+tabTitle,()->close(t),0,20,0);
            chip.addView(x,dp(44),dp(44));
            if(selected)chip.post(()->{if(chip.isAttachedToWindow())chip.requestRectangleOnScreen(new Rect(0,0,chip.getWidth(),chip.getHeight()),true);});
        }
    }
    private void syncPage(){
        if(current==null)return;
        updateBack();
        active(back,editing||!current.home||!current.url.isEmpty()||tabs.size()>1);
        active(forward,!editing&&!current.home&&current.next);
        if(!editing){
            Uri uri=Uri.parse(current.url);
            String host=uri.getHost();
            String display=current.url;
            if(!TextUtils.isEmpty(host)){
                display=host+(uri.getPort()<0?"":":"+uri.getPort());
                if(!"https".equalsIgnoreCase(uri.getScheme()))display=uri.getScheme()+"://"+display;
            }
            address.setText(display.isEmpty()?"搜索或输入网址":display);
            address.setContentDescription("编辑网址 "+current.url);
            refresh.setIcon(current.busy?Icon.CLOSE:Icon.RELOAD);
            refresh.setContentDescription(current.busy?"停止":"刷新");
        }
        loading.setVisibility(!editing&&!current.home&&current.busy&&!fullscreen?View.VISIBLE:View.INVISIBLE);
        loading.setProgress(current.progress);
    }
    private void updateBars(boolean lightIcons){
        int flags=View.SYSTEM_UI_FLAG_LAYOUT_STABLE|View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN|View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
        if(!lightIcons)flags|=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        if(fullscreen||isInPictureInPictureMode())flags|=View.SYSTEM_UI_FLAG_FULLSCREEN|View.SYSTEM_UI_FLAG_HIDE_NAVIGATION|View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
        getWindow().getDecorView().setSystemUiVisibility(flags);
    }
    private void render(){
        if(current==null)return;
        boolean hide=fullscreen||isInPictureInPictureMode();
        putChrome();
        strip.getLayoutParams().height=dp(50);
        bottom.getLayoutParams().height=dp(70);
        strip.setVisibility(wide&&!hide?View.VISIBLE:View.GONE);
        top.setVisibility(!hide&&!landing()?View.VISIBLE:View.GONE);
        bottom.setVisibility(!wide&&!hide&&!editing?View.VISIBLE:View.GONE);
        web.setVisibility(current.home||editing?View.INVISIBLE:View.VISIBLE);
        current.session.setActive(!current.home);
        if(!editing&&!current.home)web.requestFocus();
        syncPage();syncTabs();
    }
    private void switcher(){
        Sheet s=new Sheet("标签页  "+tabs.size());
        s.item(Icon.PLUS,"新建标签页",()->add(false));
        s.item(Icon.PRIVATE,"新建无痕标签页",()->add(true));
        gap(s.body,10);
        for(Tab t:tabs){
            LinearLayout row=box(false);s.body.addView(row,-1,dp(68));
            boolean selected=t==current;
            String tabTitle=t.incognito&&!current.incognito?"无痕标签页":t.name();
            touch(row,tabTitle,()->{s.dialog.dismiss();select(t);},selected?soft:0,17,0);
            row.addView(new Glyph(this,t.incognito?Icon.PRIVATE:t.home?Icon.HOME:Icon.PAGE,selected?accent:secondary,23),dp(48),-1);
            LinearLayout info=box(true);info.setGravity(Gravity.CENTER_VERTICAL);
            info.addView(label(tabTitle,16,text,true),-1,-2);
            if(!t.home&&!t.incognito){gap(info,3);info.addView(label(t.url,12,secondary,false),-1,-2);}
            grow(row,info,-1);
            button(row,Icon.CLOSE,"关闭标签页",()->{s.dialog.dismiss();close(t);if(tabs.size()>1)switcher();},secondary);
            gap(s.body,4);
        }
        s.show();
    }
    private void lists(){
        Sheet s=new Sheet("过滤规则");
        int header=s.body.getChildCount();
        Runnable redraw=()->{
            s.body.removeViews(header,s.body.getChildCount()-header);
            JSONObject data=filterLists.snapshot();
            if(data==null){
                s.note(filterLists.state());
                s.item(Icon.RELOAD,"重新连接",()->filterLists.send("status",""));
                return;
            }
            boolean busy=data.optBoolean("busy");
            if(current.incognito&&!filterLists.privateReady())s.note("无痕模式下不可用");
            JSONArray exceptions=data.optJSONArray("exceptions");
            if(!current.incognito&&exceptions!=null){
                String host=isWeb()?Uri.parse(current.url).getHost():null;
                if(host!=null){
                    host=host.toLowerCase(Locale.ROOT);
                    boolean excluded=false;
                    for(int i=0;i<exceptions.length();i++)excluded|=host.equals(exceptions.optString(i));
                    if(host.matches("[a-z0-9.-]{1,253}")&&!Arrays.asList("www.youtube.com","m.youtube.com",
                            "youtube.com","www.youtube-nocookie.com").contains(host)){
                        s.note("普通标签页 · "+host);
                        listAction(s,Icon.SHIELD,excluded?"恢复此域名的规则过滤":"暂停此域名的规则过滤","except",host,busy);
                    }
                }
            }
            for(String id:new String[]{"easylist","easyprivacy"}){
                JSONObject row=data.optJSONObject(id);
                if(row==null)continue;
                boolean on=row.optBoolean("enabled");
                String title=id.equals("easylist")?"EasyList · 广告":"EasyPrivacy · 跟踪";
                String line=title+(on?"  已开启":"  已关闭");
                LinearLayout toggle=s.item(on?Icon.CHECK:Icon.SHIELD,line,()->{});
                toggle.setBackground(shape(soft,16,0));
                toggle.setOnClickListener(v->filterLists.send("toggle",id));
                active(toggle,!busy&&row.optInt("count")>0);
                long checked=row.optLong("checked");
                String details=(row.optBoolean("cached")?"本地更新版 ":"内置 ")+row.optString("version")
                    +"  ·  "+row.optInt("count")+" 条网络规则"
                    +"\n跳过 "+row.optInt("ignored")+" 条，去重 "+row.optInt("duplicates")+" 条";
                if(!current.incognito)details+="\n普通会话已拦截 "+row.optLong("blocked")+" 次";
                if(checked>0)details+="\n检查于 "+java.text.DateFormat.getDateTimeInstance(
                    java.text.DateFormat.SHORT,java.text.DateFormat.SHORT).format(new Date(checked));
                if(!row.optString("info").isEmpty())details+="\n"+row.optString("info");
                s.note(details);
                listAction(s,Icon.RELOAD,"更新 "+(id.equals("easylist")?"EasyList":"EasyPrivacy"),"update",id,busy);
                if(row.optBoolean("cached"))listAction(s,Icon.BACK,"恢复内置版","reset",id,busy);
                gap(s.body,8);
            }
            listAction(s,Icon.TUNE,"自动更新 · "+(data.optBoolean("auto")?"已开启":"已关闭"),"auto","",busy);
            if(!current.incognito&&exceptions!=null&&exceptions.length()>0){
                s.note("本机例外 · 仅匹配发起请求的完整域名，刷新后生效。点按移除。");
                for(int i=0;i<exceptions.length();i++){
                    String host=exceptions.optString(i);
                    listAction(s,Icon.CLOSE,host,"except",host,busy);
                }
            }
            s.note("点按列表名称切换，设置对所有标签页生效。更新仅连接 easylist.to。开启自动更新后，在浏览器运行时每 4 天检查已启用的列表。");
            s.note("支持部分网络规则和元素选择器。YouTube 页面由独立的视频过滤开关控制。");
        };
        filterLists.changed=redraw;
        s.dialog.setOnDismissListener(d->{if(filterLists.changed==redraw)filterLists.changed=null;});
        redraw.run();s.show();
        filterLists.send("status","");
    }
    private void listAction(Sheet s,Icon icon,String label,String action,String id,boolean busy){
        LinearLayout item=s.item(icon,label,()->{});
        item.setOnClickListener(v->filterLists.send(action,id));
        active(item,!busy);
    }
    private void protection(){
        Sheet s=new Sheet("隐私防护");
        LinearLayout status=box(false);status.setBackground(shape(soft,18,0));
        status.addView(new Glyph(this,Icon.SHIELD,accent,28),dp(56),-1);
        grow(status,label("跟踪保护已开启",16,accent,true),-1);
        s.body.addView(status,-1,dp(62));gap(s.body,8);
        s.item(Icon.TUNE,"过滤规则 · EasyList / EasyPrivacy",this::lists);
        s.note("YouTube 广告过滤 · "+videoShield.state(current.incognito));
        if(!current.incognito)s.note(videoShield.summary());
        s.note("播放器响应数不等于跳过的广告数。视频内嵌广告可能仍会出现。");
        if(videoShield.available()){
            boolean before=videoShield.enabled();
            s.item(Icon.SHIELD,before?"关闭 YouTube 广告过滤":"开启 YouTube 广告过滤",()->
                videoShield.toggle(()->{
                    if(isFinishing()||isDestroyed())return;
                    String note=before==videoShield.enabled()?"切换失败，请稍后重试":"已更改，请刷新已打开的 YouTube 页面";
                    Toast.makeText(this,note,Toast.LENGTH_LONG).show();
                }));
        }else s.item(Icon.RELOAD,"重新检查过滤组件",()->videoShield.install());
        s.note("Gecko 跟踪保护 · 一次请求可能对应多个事件。");
        s.note("当前标签页   "+current.blocked+" 次"+(current.incognito?"":"\n本次会话的普通标签页   "+blocks+" 次"));
        s.note("只在内存中计数，不记录被拦截的网址。结束浏览器会话时清空。");
        s.show();
    }
    private boolean isWeb(){return !current.home&&destination(current.url,false)!=null;}
    private void share(){
        if(!isWeb())return;
        startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,current.url),"分享网址"));
    }
    private void copyLink(String link){
        ClipData clip=ClipData.newPlainText("网址",link);
        if(current.incognito){
            android.os.PersistableBundle extra=new android.os.PersistableBundle();
            extra.putBoolean("android.content.extra.IS_SENSITIVE",true);
            clip.getDescription().setExtras(extra);
        }
        getSystemService(ClipboardManager.class).setPrimaryClip(clip);
        if(Build.VERSION.SDK_INT<33)Toast.makeText(this,"已复制链接",Toast.LENGTH_SHORT).show();
    }
    private void menu(){
        Sheet s=new Sheet("Aurenza");
        s.item(Icon.PLUS,"新建标签页",()->add(false));s.item(Icon.PRIVATE,"新建无痕标签页",()->add(true));
        if(isWeb()){
            s.item(Icon.COPY,"复制链接",()->copyLink(current.url));
            s.item(Icon.SHARE,"分享网页",this::share);
            if(!current.incognito)s.item(Icon.BOOKMARK,"添加到主页",()->{
                for(int i=0;i<(wide?6:4);i++)if(site(i,true).isEmpty()){editSite(i);return;}
                Toast.makeText(this,"快捷方式已满，请先移除一个",Toast.LENGTH_SHORT).show();customize();
            });
            s.item(Icon.DESKTOP,current.desktop?"切换为移动网站":"查看桌面网站",()->{
                current.desktop=!current.desktop;
                GeckoSessionSettings settings=current.session.getSettings();
                settings.setUserAgentMode(current.desktop?GeckoSessionSettings.USER_AGENT_MODE_DESKTOP:GeckoSessionSettings.USER_AGENT_MODE_MOBILE);
                settings.setViewportMode(current.desktop?GeckoSessionSettings.VIEWPORT_MODE_DESKTOP:GeckoSessionSettings.VIEWPORT_MODE_MOBILE);
                current.session.reload();
            });
        }
        s.item(Icon.SHIELD,"隐私防护",this::protection);
        s.item(Icon.TUNE,"过滤规则",this::lists);
        s.item(Icon.TUNE,"自定义主页",this::customize);
        s.item(Icon.PAGE,"开源许可",this::licenses);
        s.item(Icon.CLOSE,"关闭当前标签页",()->close(current));
        s.show();
    }
    private void licenses(){
        String[] labels={"运行时组件与源码","Mozilla Public License 2.0","Apache License 2.0",
                "Google Play 服务第三方声明","过滤规则与匹配引擎","Gecko 内置许可"};
        String[] files={"components","mpl","apache","google","lists"};
        new AlertDialog.Builder(this).setTitle("开源许可").setItems(labels,(dialog,i)->{
            if(i==files.length){add(current.incognito);open("about:license");return;}
            // Recycle short paragraphs instead of laying out a 700 KiB TextView.
            new Thread(()->{
                ArrayList<String> pages=new ArrayList<>();
                try(java.io.BufferedReader reader=new java.io.BufferedReader(new java.io.InputStreamReader(
                        getAssets().open("licenses/"+files[i]+".txt"),java.nio.charset.StandardCharsets.UTF_8))){
                    StringBuilder page=new StringBuilder();
                    for(String line;(line=reader.readLine())!=null;){
                        page.append(line).append('\n');
                        if(page.length()>=1200){pages.add(page.toString());page.setLength(0);}
                    }
                    if(page.length()>0)pages.add(page.toString());
                }catch(java.io.IOException e){pages.clear();pages.add("无法读取许可文件");}
                runOnUiThread(()->{
                    if(isFinishing()||isDestroyed())return;
                    ListView listView=new ListView(this);
                    listView.setDivider(null);
                    listView.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_list_item_1,pages){
                        @Override public View getView(int pos,View reuse,ViewGroup parent){
                            TextView v=reuse instanceof TextView?(TextView)reuse:new TextView(getContext());
                            v.setPadding(dp(16),0,dp(16),0);
                            v.setTextIsSelectable(true);
                            v.setText(getItem(pos));
                            return v;
                        }
                    });
                    new AlertDialog.Builder(this).setTitle(labels[i]).setView(listView)
                            .setPositiveButton(android.R.string.ok,null).show();
                });
            },"license-reader").start();
        }).show();
    }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        getOnBackPressedDispatcher().addCallback(this,legacyBack);
        if(runtime==null)runtime=GeckoRuntime.create(getApplicationContext(),new GeckoRuntimeSettings.Builder().aboutConfigEnabled(false).build());
        if(videoShield==null)videoShield=new VideoShield(runtime);
        if(filterLists==null)filterLists=new FilterLists(runtime);
        prefs=getSharedPreferences("start",MODE_PRIVATE);wallpaper=prefs.getInt("wallpaper",0);
        if(Build.VERSION.SDK_INT>=29)getWindow().setNavigationBarContrastEnforced(false);
        root=new FrameLayout(this);stack=box(true);root.addView(stack,-1,-1);
        stack.setOnApplyWindowInsetsListener((v,i)->{
            edgeLeft=i.getSystemWindowInsetLeft();edgeTop=i.getSystemWindowInsetTop();
            edgeRight=i.getSystemWindowInsetRight();edgeBottom=i.getSystemWindowInsetBottom();
            v.setPadding(edgeLeft,edgeTop,edgeRight,edgeBottom);
            if(current!=null)layoutHome();
            return i.consumeSystemWindowInsets();
        });
        strip=box(false);stack.addView(strip,-1,dp(50));
        top=box(false);stack.addView(top,-1,-2);
        FrameLayout surface=new FrameLayout(this);
        stack.addView(surface,new LinearLayout.LayoutParams(-1,0,1));
        web=new GeckoView(this);surface.addView(web,-1,-1);
        loading=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
        loading.setProgressTintList(android.content.res.ColorStateList.valueOf(0xff00b997));
        surface.addView(loading,-1,dp(3));
        suggestions=new ScrollView(this);matches=box(true);suggestions.addView(matches,-1,-2);
        surface.addView(suggestions,-1,-1);
        bottom=box(false);stack.addView(bottom,-1,dp(70));
        web.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->updatePip());
        setContentView(root);add(false);
    }
    @Override public void onConfigurationChanged(Configuration c){
        super.onConfigurationChanged(c);
        String pending=editing?input.getText().toString():null;
        render();
        if(editing){input.setText(pending);input.setSelection(input.length());input.requestFocus();}
    }
    @Override protected void onUserLeaveHint(){
        if(Build.VERSION.SDK_INT<31&&fullscreen&&getPackageManager().hasSystemFeature("android.software.picture_in_picture"))
            try{enterPictureInPictureMode(new PictureInPictureParams.Builder().build());}catch(IllegalStateException ignored){}
    }
    @Override public void onPictureInPictureModeChanged(boolean pip,Configuration c){super.onPictureInPictureModeChanged(pip,c);render();}
    @Override protected void onDestroy(){
        if(unregisterBack!=null)unregisterBack.run();
        web.releaseSession();for(Tab t:tabs)t.session.close();super.onDestroy();
    }
}
