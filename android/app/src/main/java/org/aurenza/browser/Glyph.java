// SPDX-License-Identifier: MPL-2.0
package org.aurenza.browser;

import android.content.Context;
import android.graphics.*;
import android.view.View;
import androidx.core.graphics.PathParser;

/** Shared 24-unit stroke grid, independent of system fonts and emoji. */
final class Glyph extends View {
    enum Icon {
        BACK("M15 5L8 12L15 19"), FORWARD("M9 5L16 12L9 19"),
        GO("M4 12H20M13 5L20 12L13 19"),
        PLUS("M5 12H19M12 5V19"), CLOSE("M6 6L18 18M6 18L18 6"),
        TABS("M6 3H18Q21 3 21 6V18Q21 21 18 21H6Q3 21 3 18V6Q3 3 6 3Z"),
        MENU("M3 6H21M3 12H21M3 18H16"),
        SEARCH("M18 10.5A7.5 7.5 0 1 1 3 10.5A7.5 7.5 0 1 1 18 10.5M16 16L21 21"),
        SHIELD("M12 2L20 5V11Q20 18 12 22Q4 18 4 11V5ZM8.5 11.5L11 14L15.8 9"),
        HOME("M3 10L12 2.8L21 10V19Q21 21 19 21H15V14H9V21H5Q3 21 3 19Z"),
        RELOAD("M20 10A8 8 0 1 0 19.5 15M20 4V10H14"),
        PRIVATE("M3 11L6 5Q7 3 12 5Q17 3 18 5L21 11M2 11H22M10 17A3.4 3.4 0 1 1 3.2 17A3.4 3.4 0 1 1 10 17M20.8 17A3.4 3.4 0 1 1 14 17A3.4 3.4 0 1 1 20.8 17M10 17Q12 15 14 17"),
        TUNE("M3 7H7M13 7H21M3 17H12M18 17H21M13 7A3 3 0 1 1 7 7A3 3 0 1 1 13 7M18 17A3 3 0 1 1 12 17A3 3 0 1 1 18 17"),
        PAGE("M6 3H14L19 8V21H5V3ZM13 3V9H19M9 13H15M9 17H13"),
        DESKTOP("M4 4H20Q22 4 22 6V16H2V6Q2 4 4 4ZM12 16V20M8 20H16"),
        BOOKMARK("M6 21V5Q6 3 8 3H16Q18 3 18 5V21L12 17Z"),
        SHARE("M9 8L5 8Q3 8 3 10V19Q3 21 5 21H19Q21 21 21 19V10Q21 8 19 8H16M12 14V2M7.5 6.5L12 2L16.5 6.5"),
        COPY("M9 8H21V21H9ZM15 5V3H3V15H6"),
        CHECK("M4 12L10 18L20 6"),
        LINK("M10 7L12.5 4.5A5 5 0 0 1 19.5 11.5L17 14M7 10L4.5 12.5A5 5 0 0 0 11.5 19.5L14 17M8 16L16 8"),
        LOCK("M5 10H19V21H5ZM8 10V7A4 4 0 0 1 16 7V10M12 14V17"),
        CODE("M7 6L1.5 12L7 18M17 6L22.5 12L17 18M14 3L10 21"),
        PLAY("M8 5L19 12L8 19Z");
        final Path path;
        Icon(String value){path=PathParser.createPathFromPathData(value);}
    }
    private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
    private Icon icon;
    void setIcon(Icon next){if(icon!=next){icon=next;invalidate();}}
    private final int tint;
    private final float size;
    int count;
    public Glyph(Context ctx){this(ctx,Icon.HOME,Color.BLACK,24);}
    Glyph(Context ctx,Icon icon,int color,float dp){
        super(ctx);this.icon=icon;tint=color;size=dp*getResources().getDisplayMetrics().density;
        paint.setStrokeCap(Paint.Cap.ROUND);paint.setStrokeJoin(Paint.Join.ROUND);
        paint.setTextAlign(Paint.Align.CENTER);paint.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
    }
    @Override protected void onDraw(Canvas c){
        c.translate((getWidth()-size)*.5f,(getHeight()-size)*.5f);
        c.scale(size/24,size/24);
        paint.setColor(tint);paint.setStrokeWidth(1.85f);
        paint.setStyle(icon==Icon.PLAY?Paint.Style.FILL:Paint.Style.STROKE);
        c.drawPath(icon.path,paint);
        if(icon==Icon.TABS&&count>0){
            paint.setStyle(Paint.Style.FILL);paint.setTextSize(count<10?11:9);
            c.drawText(count>99?"99+":String.valueOf(count),12,12-(paint.ascent()+paint.descent())/2,paint);
        }
    }
}
