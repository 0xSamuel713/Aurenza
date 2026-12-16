// SPDX-License-Identifier: MPL-2.0
package org.aurenza.browser;

import android.content.Context;
import android.graphics.*;
import android.view.View;
import java.util.Random;

/** A local, resolution-independent new-tab landscape. No wallpaper downloads or timers. */
final class Scenery extends View {
    // Sky, dusk, haze, light, far cliffs, near cliffs, shore, lake, deep water.
    private static final int[][] COLORS={
        {0xff172949,0xff536baf,0xffe29bb2,0xffffcc93,0xffa9759a,0xff565681,0xff1c3455,0xffb88eac,0xff091b31},
        {0xff0d3150,0xff207e9d,0xff77cdc6,0xffd1f5d9,0xff64b1bc,0xff326d8b,0xff103853,0xff6ec9c0,0xff041a2c},
        {0xff11152e,0xff403b84,0xff9478ce,0xffffbfdf,0xff73589e,0xff443b79,0xff242454,0xff8c75d0,0xff0d0e29}
    };
    private final Paint ink=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.DITHER_FLAG);
    private final Path path=new Path();
    private final int theme;
    private final Picture picture=new Picture();

    public Scenery(Context context){this(context,0);}
    Scenery(Context context,int index){
        super(context);theme=index;
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }
    private void color(int value){ink.setShader(null);ink.setColor(value);}
    private void wash(Canvas c,float start,float end,int[] colors,float[] stops){
        color(Color.WHITE);
        ink.setShader(new LinearGradient(0,start,0,end,colors,stops,Shader.TileMode.CLAMP));
        c.drawRect(0,start,c.getWidth(),end,ink);
    }
    private void glow(Canvas c,float x,float y,float radius,int tint){
        color(Color.WHITE);
        ink.setShader(new RadialGradient(x,y,radius,tint,tint&0xffffff,Shader.TileMode.CLAMP));
        c.drawCircle(x,y,radius,ink);
    }
    private void pine(Canvas c,float x,float y,float size){
        path.rewind();path.moveTo(x,y-size);
        for(int side=1;side>=-1;side-=2){
            for(int i=1;i<=6;i++){
                float width=size*(.034f+.021f*i)*side,top=y-size*(1-.16f*i);
                path.lineTo(x+width,top);path.lineTo(x+width*.51f,top-size*.04f);
            }
            path.lineTo(x,y);path.close();path.moveTo(x,y-size);
        }
        c.drawPath(path,ink);
    }
    private void ridge(Canvas c,Random rng,float base,float scale,int tint,float trees,float... profile){
        float width=c.getWidth(),span=width/(profile.length-1);
        color(tint);path.rewind();path.moveTo(0,base+scale*.008f);
        float noise=0;
        for(int i=0;i<=420;i++){
            float x=i*width/420;
            int k=Math.min((int)(x/span),profile.length-2);
            noise=noise*.86f+(rng.nextFloat()-.5f)*.006f;
            float y=base-scale*Math.max(-.008f,profile[k]+(profile[k+1]-profile[k])*(x/span-k)+noise);
            path.lineTo(x,y);
        }
        path.lineTo(width,base+scale*.008f);path.close();c.drawPath(path,ink);
        if(trees==0)return;
        for(int i=0;i<220;i++){
            float x=width*rng.nextFloat();
            int k=Math.min((int)(x/span),profile.length-2);
            float v=profile[k]+(profile[k+1]-profile[k])*(x/span-k);
            if(v>.012f)pine(c,x,base-scale*v+scale*.007f,scale*trees*(.26f+.74f*rng.nextFloat()));
        }
    }
    @Override protected void onDraw(Canvas c){c.drawPicture(picture);}
    @Override protected void onSizeChanged(int width,int height,int oldWidth,int oldHeight){
        if(width<=0||height<=0)return;
        Canvas c=picture.beginRecording(width,height);
        try{landscape(c);}finally{picture.endRecording();}
    }
    private void landscape(Canvas c){
        int[] p=COLORS[theme];
        Random rng=new Random(71);
        float w=getWidth(),h=getHeight(),s=Math.min(h,w*1.45f);
        float horizon=h*.525f,sunX=w*.675f,sunY=horizon-s*.145f,r=s*.047f;
        wash(c,0,horizon,prefix(p),new float[]{0,.44f,.78f,1});
        glow(c,sunX,sunY,s*.38f,0x9dffce9d);
        for(int i=0;i<105;i++){
            color(((32+rng.nextInt(140))<<24)|0xf0fcff);
            c.drawCircle(w*rng.nextFloat(),horizon*rng.nextFloat()*.52f,s*(.0004f+.00095f*rng.nextFloat()),ink);
        }
        for(int i=0;i<24;i++){
            float x=w*rng.nextFloat(),y=horizon*(.51f+.34f*rng.nextFloat());
            color(0x18ffeddb);
            c.drawOval(x-s*.12f,y,x+s*.13f,y+s*(.0007f+.004f*rng.nextFloat()),ink);
        }
        glow(c,sunX,sunY,r*2.4f,0x8affdfac);
        color(theme==1?0xffedfffc:0xffffefd1);c.drawCircle(sunX,sunY,r,ink);
        // Three swifts at different distances.
        for(int i=0;i<3;i++){
            float x=w*(.27f+i*.054f), y=horizon-s*(.165f+(i==1?.029f:i*.004f));
            float a=s*(i==1?.013f:.009f);
            color(0xad273252);path.rewind();path.moveTo(x-a,y-a*.36f);
            path.quadTo(x-a*.38f,y-a*.45f,x,y);path.quadTo(x+a*.46f,y-a*.55f,x+a,y-a*.46f);
            path.quadTo(x+a*.5f,y-a*.33f,x,y+a*.24f);path.close();c.drawPath(path,ink);
        }
        wash(c,horizon,h,new int[]{p[7],p[6],p[8]},new float[]{0,.4f,1});
        glow(c,sunX,horizon,s*.18f,0x70ffcea6);
        for(int i=0;i<540;i++){
            float d=rng.nextFloat(),x=rng.nextFloat()*w;
            boolean ray=Math.abs(x-sunX)<r*(.76f+1.55f*d)&&d<.4f;
            color(ray?0x7ffff2ca:0x2496c3dc);
            float y=horizon+d*(h-horizon);
            c.drawOval(x,y,x+s*(.004f+.053f*rng.nextFloat()),y+s*.0016f,ink);
        }
        ridge(c,rng,horizon,s,p[4],0,.19f,.154f,.17f,.122f,.13f,.074f,.11f,.072f,.09f,.052f,.066f,.03f,.048f,.09f,.068f,.105f,.16f);
        ridge(c,rng,horizon,s,p[5],.014f,.123f,.116f,.075f,.086f,.048f,.036f,.022f,.008f,.014f,.03f,.066f,.087f,.114f);
        ridge(c,rng,horizon+s*.016f,s,p[6],.035f,.1f,.078f,.046f,.036f,.014f,.003f,-.015f,-.015f,-.015f,.008f,.019f,.056f,.068f);
        color(p[8]);
        // Taper two dark headlands into the lake, with trees rooted on their slopes.
        for(int side=0;side<2;side++){
            c.save();
            if(side==1){c.translate(w,0);c.scale(-1,1);}
            float length=w*(side==0?.28f:.23f);
            float bank=horizon+s*(side==0?.079f:.063f);
            path.rewind();path.moveTo(0,bank-s*.027f);
            path.lineTo(length,bank);path.lineTo(0,bank+s*.007f);path.close();c.drawPath(path,ink);
            for(int i=0;i<85;i++){
                float x=rng.nextFloat();
                float height=s*(.012f+.115f*(1-x)*(1-x))*rng.nextFloat();
                pine(c,length*x,bank-s*.025f*(1-x),height);
            }
            c.restore();
        }
        wash(c,horizon,h,new int[]{0,0x4812203b,0xcd061225,0xf7091224},new float[]{0,.19f,.7f,1});
        color(0x13000011);c.drawRect(0,0,w,h,ink);
    }
    private static int[] prefix(int[] p){return new int[]{p[0],p[1],p[2],p[3]};}
}
