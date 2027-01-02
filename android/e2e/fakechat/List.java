package com.example.fakechat;
import android.app.*; import android.content.*; import android.os.*; import android.widget.*;
/** The list of chats; the chat itself opens on top of it, so a test sees whether the phone came back to the same place. */
public class List extends Activity {
  protected void onCreate(Bundle b){ super.onCreate(b); TextView t=new TextView(this); t.setText("LIST"); setContentView(t); startActivity(new Intent(this, Chat.class)); }
}
