# Android apps

This project builds three separately installable Android wrappers around the
deployed web app:

| App | Package ID | Start page |
| --- | --- | --- |
| FBS | `com.change2live.fbs` | `/fbs` |
| MetaTrader 5 | `com.change2live.meridian` | `/?phone=true` |
| Vantex AI Scalper Bot | `com.change2live.vantex` | `/vantex` |

Each wrapper loads the HTTPS-hosted app, so an internet connection is required.
The WebView enables JavaScript and browser storage, keeps app navigation inside
the hosted domain, and opens other web links in the device browser.

To share the paper account, create an account or sign in with email and password
in Vantex first, then use the same credentials in FBS and MetaTrader 5. The
Vantex bot executes in Vantex; the other apps show the shared paper balance,
positions, orders, and history.

With JDK 17 and Android SDK Platform 35 plus Build Tools 35.0.0 installed, run
from this directory:

```powershell
.\gradlew.bat :app:assembleFbsDebug :app:assembleMeridianDebug :app:assembleVantexDebug
```

Debug APKs are written to `app\build\outputs\named-apk\` as `FBS.apk`,
`MetaTrader-5.apk`, and `Vantex-AI-Scalper-Bot.apk`. They are debug-signed for
testing and are not Play Store release packages.
