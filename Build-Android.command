#!/bin/bash
set -e
cd "$(dirname "$0")"
ROOT="$PWD"
if [ -x "/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/java" ]; then
 export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
elif [ -z "${JAVA_HOME:-}" ]; then
 export JAVA_HOME="$(/usr/libexec/java_home -v 17+ 2>/dev/null || true)"
fi
if [ -z "${JAVA_HOME:-}" ] || [ ! -x "$JAVA_HOME/bin/java" ]; then echo "Install Android Studio (JDK 17+) first."; read -rp "Press Enter to close."; exit 1; fi
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
if [ ! -d "$ANDROID_HOME/platforms/android-35" ]; then echo "In Android Studio > SDK Manager, install Android SDK Platform 35 and latest Build Tools."; read -rp "Press Enter to close."; exit 1; fi
if [ -x "$HOME/Downloads/OpenBot/robot/android/gradlew" ]; then
 "$HOME/Downloads/OpenBot/robot/android/gradlew" -p "$ROOT/android" :app:assembleDebug
elif command -v gradle >/dev/null; then
 gradle -p "$ROOT/android" :app:assembleDebug
else
 echo "Open the android folder in Android Studio, sync with Gradle 8.9+, then Build > Build APK(s)."
 echo "Alternatively, install Gradle 8.9+ or use the official OpenBot clone's Gradle wrapper."
 read -rp "Press Enter to close."; exit 1
fi
cp "$ROOT/android/app/build/outputs/apk/debug/app-debug.apk" "$ROOT/MG-Delivery-Robot-Android-2.0-rc1.apk"
echo "APK built: $ROOT/MG-Delivery-Robot-Android-2.0-rc1.apk"
echo "Install this development APK on Huawei before connecting it to the robot."
read -rp "Press Enter to close."
