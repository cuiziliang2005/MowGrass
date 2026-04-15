# android-arena

A mobile-first, modular rewrite of the original single-file canvas game with:

- responsive landscape canvas rendering for Android-class screens
- touch joystick + aim pad controls
- preserved multi-language UI
- battle-royale-oriented client state machine
- WebSocket protocol with room lifecycle, reconnect token, and spectator-ready server flow
- in-client room list, join/spectate actions, and persistent leaderboard panel
- Capacitor-based Android wrapper entry point

## Run the web client

```bash
cd android-arena
npm install
npm run dev
```

Open `http://127.0.0.1:8080`.

## Run the local WebSocket server

```bash
cd android-arena
npm install
npm run server
```

The local server listens on `ws://127.0.0.1:11760`.

Current server-side structure:

- multi-room room manager instead of a single global match object
- short staging window so near-simultaneous players can enter the same match before the round starts
- reconnect token support in handshake/auth flow
- disconnect to AI takeover timing hooks for later authoritative-match hardening

HTTP endpoints exposed by the server:

- `/` health and runtime summary
- `/rooms` current room list
- `/leaderboard` persistent aggregated leaderboard
- `/history` recent finished matches

## Validate files

```bash
cd android-arena
npm run validate
```

## Android wrapper

After dependencies are installed and the Android SDK is configured:

```bash
cd android-arena
npx cap add android
npx cap copy android
cd android
./gradlew assembleDebug
```

If the shell already exports `HTTP_PROXY` or `HTTPS_PROXY`, the wrapper script forwards those values into the Gradle JVM so Android dependency downloads can use the same proxy.

The Android build uses `google()` and `mavenCentral()` directly. In this environment the Aliyun mirror failed during TLS handshake, so the standard repositories are the reliable choice.

Capacitor 7 in this project requires Java 21 for Android compilation. If you bootstrap a project-local JDK 21 under `.tooling/jdk-21`, you can build with:

```bash
cd android-arena
npm run android:debug:localjdk
```

The generated debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.

To rebuild the APKs after your own changes:

```bash
cd android-arena
npm install
npm run validate
npm run cap:copy
npm run android:debug:localjdk
```

The generated debug APK is:

```bash
android/app/build/outputs/apk/debug/app-debug.apk
```

For a signed local release APK, first keep `android/keystore.properties` and `android/keystores/` available on your machine, then run:

```bash
cd android-arena/android
JAVA_HOME=../.tooling/jdk-21 PATH=../.tooling/jdk-21/bin:$PATH ./gradlew assembleRelease
```

The generated release APK is:

```bash
android/app/build/outputs/apk/release/app-release.apk
```

If the public server `ws://124.223.53.33:11760` is unreachable, edit the in-game server field to `ws://127.0.0.1:11760` and run the local server.

## Remote Ubuntu server deployment

The multiplayer prototype server can run as a plain Node.js systemd service on Ubuntu.

Validated host setup:

- Ubuntu 24.04
- `nodejs` 18.19.1 from Ubuntu repositories
- `npm` 9.2.0
- TCP `11760`

Deployment directory used on the public host:

```bash
/home/ubuntu/android-arena-server
```

Runtime command:

```bash
cd /home/ubuntu/android-arena-server
node server/index.mjs
```

Persistent server data directory used by the systemd service:

```bash
/home/ubuntu/android-arena-data
```

Systemd service template:

```bash
sudo cp server/android-arena.service /etc/systemd/system/android-arena.service
sudo systemctl daemon-reload
sudo systemctl enable --now android-arena.service
```

Health check on the host:

```bash
curl http://127.0.0.1:11760
```

Expected response:

```json
{"ok":true,"service":"android-arena-server","port":11760}
```

Important network note:

- Host-level firewall is not blocking the service when it listens on `0.0.0.0:11760`
- If public access to `124.223.53.33:11760` still times out, the cloud security group or provider firewall must allow inbound TCP `11760`
- This particular server had a broken `cloudflare-client` APT source; it was disabled before installing Node.js so `apt update` could succeed

## Upload To GitHub

If you want to publish only this game project, use the `android-arena/` directory itself as the GitHub repository root instead of the larger `gnb/` workspace.

Before pushing, keep these local-only paths untracked:

- `.android-sdk/`
- `.tooling/`
- `.runtime-data/`
- `node_modules/`
- `android/.gradle/`
- `android/app/build/`
- `android/build/`
- `android/local.properties`
- `android/keystore.properties`
- `android/keystores/`
