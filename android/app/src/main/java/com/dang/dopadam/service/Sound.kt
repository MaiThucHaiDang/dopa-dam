package com.dang.dopadam.service

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Handler

/** Keeps the app behind the wall quiet, through audio focus: the only say one app has in the sound of another. */
class Sound(context: Context, private val handler: Handler) {
    private val audio = context.getSystemService(AudioManager::class.java)
    private var held: AudioFocusRequest? = null
    private var retries = 0

    val isPlaying: Boolean get() = audio?.isMusicActive == true

    /** Pauses what plays until [release]. An app that is still starting asks for the sound after the wall fell: taken back. */
    fun hold() {
        retries = 0
        take()
    }

    private fun take() {
        val previous = held
        lateinit var request: AudioFocusRequest
        request = request(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT) { change ->
            if (change == AudioManager.AUDIOFOCUS_LOSS && held === request && retries++ < MAX_RETRIES) {
                handler.postDelayed({ if (held === request) take() }, RETRY_MS)
            }
        }
        held = request
        audio?.requestAudioFocus(request)
        previous?.let { audio?.abandonAudioFocusRequest(it) }
    }

    /** Whoever was paused goes on. */
    fun release() {
        held?.let { audio?.abandonAudioFocusRequest(it) }
        held = null
    }

    /** Whoever was paused or plays stops for good: it has to be started again by hand. */
    fun silence() {
        val previous = held
        held = null
        val request = request(AudioManager.AUDIOFOCUS_GAIN) {}
        audio?.requestAudioFocus(request)
        previous?.let { audio?.abandonAudioFocusRequest(it) }
        audio?.abandonAudioFocusRequest(request)
    }

    private fun request(gain: Int, onChange: (Int) -> Unit) = AudioFocusRequest.Builder(gain)
        .setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build(),
        )
        .setOnAudioFocusChangeListener(onChange, handler)
        .build()

    private companion object {
        const val RETRY_MS = 250L
        const val MAX_RETRIES = 20
    }
}
