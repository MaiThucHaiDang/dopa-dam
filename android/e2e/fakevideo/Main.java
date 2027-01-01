package com.zhiliaoapp.musically;
import android.app.*; import android.content.*; import android.media.*; import android.os.*; import android.util.Log; import android.widget.*;
public class Main extends Activity {
  static AudioTrack track; static AudioFocusRequest req; int n; TextView tv; Handler h = new Handler();
  static void log(String s){ Log.i("FAKETOK", s); }
  protected void onCreate(Bundle b){ super.onCreate(b); tv=new TextView(this); tv.setTextSize(60); tv.setBackgroundColor(0xffff2255); setContentView(tv);
    tv.setOnClickListener(v->startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra("android.intent.extra.TEXT","x"),"s")));
    setPictureInPictureParams(new PictureInPictureParams.Builder().setAutoEnterEnabled(true).build());
    h.post(new Runnable(){public void run(){ tv.setText("VIDEO "+(n++)); h.postDelayed(this,500);} }); play(); }
  void play(){ AudioManager am=getSystemService(AudioManager.class);
    AudioAttributes aa=new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build();
    if(track==null){ int len=44100; track=new AudioTrack(aa,new AudioFormat.Builder().setSampleRate(44100).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build(),len*2,AudioTrack.MODE_STATIC,0);
      short[] d=new short[len]; for(int i=0;i<len;i++) d[i]=(short)(3000*Math.sin(i*0.06)); track.write(d,0,len); track.setLoopPoints(0,len,-1);
      req=new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN).setAudioAttributes(aa).setOnAudioFocusChangeListener(f->{ log("focus "+f); if(f<0) track.pause(); else track.play(); log("playing "+(track.getPlayState()==3)); }).build(); }
    am.requestAudioFocus(req); track.play(); log("playing true"); }
  protected void onResume(){ super.onResume(); log("resume"); play(); }
  protected void onPause(){ super.onPause(); log("pause pip="+isInPictureInPictureMode()); }
  protected void onStop(){ super.onStop(); log("stop"); }
  protected void onDestroy(){ super.onDestroy(); log("destroy"); }
  protected void onUserLeaveHint(){ super.onUserLeaveHint(); log("leavehint"); }
  public void onPictureInPictureModeChanged(boolean p, android.content.res.Configuration c){ super.onPictureInPictureModeChanged(p,c); log("PIP "+p); }
}
