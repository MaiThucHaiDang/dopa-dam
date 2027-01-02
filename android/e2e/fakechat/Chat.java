package com.example.fakechat;
import android.app.*; import android.content.*; import android.net.Uri; import android.os.*; import android.util.Log; import android.widget.*;
/** Three links: a video app, a video screen that opens inside this task, and the web page of the intent's making. */
public class Chat extends Activity {
  static final String APP="com.zhiliaoapp.musically";
  protected void onCreate(Bundle b){ super.onCreate(b); Log.i("FAKECHAT","create"); LinearLayout l=new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL);
    add(l,"APP",new Intent().setClassName(APP,APP+".Main")); add(l,"INSIDE",new Intent().setClassName(APP,APP+".Clip"));
    add(l,"WEB",new Intent(Intent.ACTION_VIEW,Uri.parse("https://www.tiktok.com/about")).setPackage("com.android.chrome")); setContentView(l); }
  void add(LinearLayout l,String s,Intent i){ Button v=new Button(this); v.setText(s); v.setHeight(600); v.setOnClickListener(x->startActivity(i)); l.addView(v); }
  protected void onResume(){ super.onResume(); Log.i("FAKECHAT","resume"); }
}
