package com.zhiliaoapp.musically;
public class Splash extends android.app.Activity {
  protected void onCreate(android.os.Bundle b){ super.onCreate(b);
    new android.os.Handler().postDelayed(()->{ startActivity(new android.content.Intent(this, Main.class)); finish(); }, 1200); }
}
