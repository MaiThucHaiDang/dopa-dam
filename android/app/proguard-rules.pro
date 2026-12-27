# Readable stack traces (line numbers, without the original file names).
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Manifest components, Room, WorkManager, Compose and coroutines bring their own rules or are kept by AGP.

# Google sign-in: Credential Manager loads its Play services provider by reflection.
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }
