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
            resValue("string", "app_name", "FBS Companion")
            buildConfigField(
                "String",
                "START_URL",
                "\"https://change-2-live-ai.vercel.app/fbs\"",
            )
        }
        create("meridian") {
            dimension = "product"
            applicationId = "com.change2live.meridian"
            resValue("string", "app_name", "Meridian")
            buildConfigField(
                "String",
                "START_URL",
                "\"https://change-2-live-ai.vercel.app/?phone=true\"",
            )
        }
        create("vantex") {
            dimension = "product"
            applicationId = "com.change2live.vantex"
            resValue("string", "app_name", "Vantex")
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
