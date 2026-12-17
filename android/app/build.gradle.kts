import org.gradle.api.tasks.Copy

plugins {
    id("com.android.application")
}

android {
    namespace = "com.change2live.wrapper"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.change2live.wrapper"
        minSdk = 23
        targetSdk = 34
        versionCode = 1
        versionName = "1.0"
    }

    flavorDimensions += "product"
    productFlavors {
        create("fbs") {
            dimension = "product"
            applicationId = "com.change2live.fbs"
            resValue("string", "app_name", "FBS")
            buildConfigField(
                "String",
                "START_URL",
                "\"https://change-2-live-ai.vercel.app/fbs\"",
            )
        }
        create("meridian") {
            dimension = "product"
            applicationId = "com.change2live.meridian"
            resValue("string", "app_name", "MetaTrader 5")
            buildConfigField(
                "String",
                "START_URL",
                "\"https://change-2-live-ai.vercel.app/?phone=true\"",
            )
        }
        create("vantex") {
            dimension = "product"
            applicationId = "com.change2live.vantex"
            resValue("string", "app_name", "Vantex AI Scalper Bot")
            buildConfigField(
                "String",
                "START_URL",
                "\"https://change-2-live-ai.vercel.app/vantex\"",
            )
        }
    }

    buildFeatures {
        buildConfig = true
    }
}

listOf(
    "fbs" to "FBS.apk",
    "meridian" to "MetaTrader-5.apk",
    "vantex" to "Vantex-AI-Scalper-Bot.apk",
).forEach { (flavor, apkName) ->
    val flavorTitle = flavor.replaceFirstChar { it.uppercase() }
    val namedApk = tasks.register<Copy>("copy${flavorTitle}DebugApk") {
        from(layout.buildDirectory.file("outputs/apk/$flavor/debug/app-$flavor-debug.apk"))
        into(layout.buildDirectory.dir("outputs/named-apk"))
        rename { apkName }
    }
    val assembleTaskName = "assemble${flavorTitle}Debug"
    tasks.configureEach {
        if (name == assembleTaskName) finalizedBy(namedApk)
    }
}
