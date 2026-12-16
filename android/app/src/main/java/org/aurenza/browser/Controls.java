// SPDX-License-Identifier: MPL-2.0
package org.aurenza.browser;

import android.app.Dialog;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.*;
import android.graphics.drawable.*;
import android.text.TextUtils;
import android.view.*;
import android.widget.*;
import static org.aurenza.browser.Glyph.Icon;

abstract class Controls extends androidx.activity.ComponentActivity {
    static final int WHITE=Color.WHITE, MINT=0xff82f2d9, INK=0xff10213a;
    boolean dark,wide;
    int bar,panel,soft,text,secondary,accent;
    int dp(int n){return Math.round(getResources().getDisplayMetrics().density*n);}
    int width(){return getResources().getConfiguration().screenWidthDp;}
    void palette(boolean incognito){
        dark=incognito||(getResources().getConfiguration().uiMode&Configuration.UI_MODE_NIGHT_MASK)==Configuration.UI_MODE_NIGHT_YES;
        wide=width()>=600;
        bar=incognito?0xff211d36:dark?0xff101825:0xfff8fafc;
        panel=incognito?0xff2c2546:dark?0xff182333:WHITE;
        soft=incognito?0xff3e345b:dark?0xff253144:0xffeaf0f6;
        text=dark?0xfff4f8ff:INK;
        secondary=dark?0xffacbbcf:0xff58687d;
        accent=incognito?0xffcdb7ff:dark?MINT:0xff007865;
    }
    GradientDrawable shape(int color,int radius,int border){
        GradientDrawable g=new GradientDrawable();g.setCornerRadius(dp(radius));g.setColor(color);
        if(border!=0)g.setStroke(Math.max(1,dp(1)),border);
        return g;
    }
    void touch(View v,String name,Runnable task,int bg,int radius,int stroke){
        v.setContentDescription(name);v.setFocusable(true);v.setOnClickListener(x->task.run());
        v.setBackground(new RippleDrawable(ColorStateList.valueOf(0x397491ae),
                shape(bg,radius,stroke),shape(WHITE,radius,0)));
    }
    LinearLayout box(boolean vertical){
        LinearLayout v=new LinearLayout(this);
        v.setOrientation(vertical?LinearLayout.VERTICAL:LinearLayout.HORIZONTAL);
        v.setGravity(vertical?Gravity.CENTER_HORIZONTAL:Gravity.CENTER_VERTICAL);
        return v;
    }
    TextView label(String value,float size,int color,boolean bold){
        TextView v=new TextView(this);v.setText(value);v.setTextSize(size);
        v.setTextColor(color);v.setGravity(Gravity.CENTER_VERTICAL);v.setSingleLine(true);
        v.setEllipsize(TextUtils.TruncateAt.END);v.setIncludeFontPadding(false);
        if(bold)v.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        return v;
    }
    TextView paragraph(String value){
        TextView v=label(value,14,secondary,false);v.setSingleLine(false);
        v.setLineSpacing(dp(4),1);v.setPadding(dp(12),dp(6),dp(12),dp(12));return v;
    }
    void grow(LinearLayout parent,View v,int height){
        parent.addView(v,new LinearLayout.LayoutParams(0,height,1));
    }
    void gap(LinearLayout parent,int n){parent.addView(new Space(this),dp(n),dp(n));}
    Glyph button(LinearLayout row,Icon icon,String name,Runnable task,int tint){
        Glyph v=new Glyph(this,icon,tint,23);touch(v,name,task,0,24,0);
        row.addView(v,dp(48),dp(48));return v;
    }
    ImageView logo(int size){
        ImageView v=new ImageView(this);
        v.setImageResource(R.drawable.aurenza);v.setScaleType(ImageView.ScaleType.FIT_CENTER);
        v.setLayoutParams(new LinearLayout.LayoutParams(dp(size),dp(size)));return v;
    }
    void active(View v,boolean enabled){
        v.setEnabled(enabled);v.setAlpha(enabled?1:.38f);
    }
    // A bounded, scrollable action sheet also works in split-screen and landscape.
    final class Sheet {
        final Dialog dialog=new Dialog(Controls.this);
        final LinearLayout body=box(true);
        Sheet(String title){
            dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
            ScrollView scroll=new ScrollView(Controls.this);scroll.setFillViewport(false);
            body.setPadding(dp(14),dp(8),dp(14),dp(16));
            View handle=new View(Controls.this);handle.setBackground(shape(0x53798899,3,0));
            body.addView(handle,dp(36),dp(4));gap(body,6);
            LinearLayout header=box(false);body.addView(header,-1,-2);gap(header,12);
            grow(header,label(title,19,text,true),dp(52));
            button(header,Icon.CLOSE,"关闭面板",dialog::dismiss,secondary);
            gap(body,4);
            scroll.addView(body,-1,-2);
            dialog.setContentView(scroll);
            Window w=dialog.getWindow();w.setGravity(Gravity.BOTTOM);
            w.setBackgroundDrawable(shape(panel,26,0));
            w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
            w.setDimAmount(.42f);
            if((getWindow().getAttributes().flags&WindowManager.LayoutParams.FLAG_SECURE)!=0)
                w.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            dialog.setCanceledOnTouchOutside(true);
        }
        LinearLayout item(Icon icon,String name,Runnable task){
            LinearLayout row=box(false);body.addView(row,-1,dp(54));
            row.addView(new Glyph(Controls.this,icon,accent,21),dp(48),-1);
            grow(row,label(name,16,text,false),-1);gap(row,12);
            touch(row,name,()->{dialog.dismiss();task.run();},0,15,0);
            return row;
        }
        void note(String s){body.addView(paragraph(s),-1,-2);}
        void show(){
            dialog.show();
            Window w=dialog.getWindow();
            w.setLayout(wide?dp(Math.min(480,width()-40)):-1,-2);
            if(android.animation.ValueAnimator.areAnimatorsEnabled()){
                body.setAlpha(0);body.setTranslationY(dp(12));
                body.animate().alpha(1).translationY(0).setDuration(155).start();
            }
        }
    }
}
