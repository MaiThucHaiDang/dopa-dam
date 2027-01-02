package com.zhiliaoapp.musically;
/** A screen that opens inside the task of the app whose link was tapped. */
public class Clip extends android.app.Activity {
  protected void onCreate(android.os.Bundle b){ super.onCreate(b); android.widget.TextView t=new android.widget.TextView(this); t.setText("CLIP"); setContentView(t); }
}
