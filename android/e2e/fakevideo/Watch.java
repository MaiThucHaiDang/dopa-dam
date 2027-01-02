package com.zhiliaoapp.musically;
/** One video, as a notification opens it: it loads for a while and then plays, whether the screen is still there or not. */
public class Watch extends Main {
  boolean loaded;
  protected void onCreate(android.os.Bundle b){ super.onCreate(b); log("watch created"); h.postDelayed(()->{ loaded=true; log("loaded"); play(); },4000); }
  void play(){ if(loaded) super.play(); }
}
