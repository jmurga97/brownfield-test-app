import groovy.json.JsonOutput
import groovy.json.JsonSlurper

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
    id("com.facebook.react")
    id("com.callstack.react.brownfield")
    `maven-publish`
}

react {
    // Link every autolinked React Native library directly into this module so
    // the brownfield plugin can embed them all inside the produced AAR.
    autolinkLibrariesWithApp()
}

android {
    namespace = "com.example.brownfieldapptest"
    compileSdk = 36

    defaultConfig {
        minSdk = 24

        // Flags consumed by React Native at runtime; sourced from gradle.properties.
        buildConfigField("boolean", "IS_EDGE_TO_EDGE_ENABLED", properties["edgeToEdgeEnabled"].toString())
        buildConfigField("boolean", "IS_NEW_ARCHITECTURE_ENABLED", properties["newArchEnabled"].toString())
        buildConfigField("boolean", "IS_HERMES_ENABLED", properties["hermesEnabled"].toString())
    }

    buildFeatures {
        // Required so buildConfigField above actually generates BuildConfig.
        buildConfig = true
    }

    // Publish every variant of the library (needed by multipleVariants below).
    publishing {
        multipleVariants {
            allVariants()
        }
    }
}

dependencies {
    // React Native + Hermes, pinned to exactly what the app resolves for RN 0.84.1
    // (see `./gradlew :app:dependencies`). The RN gradle plugin remaps the old
    // `com.facebook.react:hermes-android` coordinate to `com.facebook.hermes`.
    api("com.facebook.react:react-android:0.84.1")
    api("com.facebook.hermes:hermes-android:250829098.0.9")

    // External maven dependencies that the autolinked RN native modules declare.
    // The fat AAR embeds each module's compiled classes but NOT these external SDKs,
    // and the published POM would otherwise only carry react/hermes/kotlin. Declaring
    // them as `api` puts them in the POM so any host consuming the AAR pulls them
    // transitively (no per-host patching). Versions come from the app's resolved
    // releaseRuntimeClasspath (`./gradlew :app:dependencies`).
    // -- UI / AndroidX (react-native-screens, gesture-handler, reanimated, worklets) --
    api("androidx.appcompat:appcompat:1.7.1")
    api("com.google.android.material:material:1.13.0")
    api("androidx.fragment:fragment-ktx:1.8.9")
    api("androidx.transition:transition-ktx:1.7.0")
    api("androidx.coordinatorlayout:coordinatorlayout:1.2.0")
    api("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
    api("androidx.core:core-ktx:1.17.0")
    api("androidx.browser:browser:1.4.0")                 // react-native-inappbrowser-reborn
    // -- Storage (async-storage legacy storage uses Room) --
    api("androidx.room:room-runtime:2.7.2")
    api("androidx.room:room-ktx:2.7.2")
    // -- Third-party SDKs --
    api("com.dynatrace.agent:agent-android:8.339.1.1004") // @dynatrace/react-native-plugin
    api("org.greenrobot:eventbus:3.3.1")                  // react-native-inappbrowser-reborn
    api("com.android.installreferrer:installreferrer:1.1.2") // react-native-device-info
    // -- Firebase (@react-native-firebase app / analytics / remote-config) --
    api(platform("com.google.firebase:firebase-bom:34.14.0"))
    api("com.google.firebase:firebase-common")
    api("com.google.firebase:firebase-analytics")
    api("com.google.firebase:firebase-config")
    api("com.google.android.gms:play-services-auth:21.5.0")
}

publishing {
    publications {
        create<MavenPublication>("mavenAar") {
            groupId = "com.example"
            artifactId = "brownfieldapptest"
            version = "0.0.1-local"
            afterEvaluate {
                from(components.getByName("default"))
            }
            pom {
                withXml {
                    /**
                     * `from(components.getByName("default"))` adds every project dependency
                     * to pom.xml. The RN third-party deps are embedded by the brownfield
                     * plugin, so strip the ones whose groupId == rootProject.name.
                     */
                    val dependenciesNode = (asNode().get("dependencies") as groovy.util.NodeList).first() as groovy.util.Node
                    dependenciesNode.children()
                        .filterIsInstance<groovy.util.Node>()
                        .filter { (it.get("groupId") as groovy.util.NodeList).text() == rootProject.name }
                        .forEach { dependenciesNode.remove(it) }
                }
            }
        }
    }
    repositories {
        mavenLocal() // ~/.m2/repository
    }
}

val moduleBuildDir: Directory = layout.buildDirectory.get()

/**
 * Same cleanup as the pom.xml above, but for the Gradle Module Metadata
 * (module.json): remove the embedded RN third-party deps.
 */
tasks.register("removeDependenciesFromModuleFile") {
    doLast {
        file("$moduleBuildDir/publications/mavenAar/module.json").run {
            val json = inputStream().use { JsonSlurper().parse(it) as Map<String, Any> }
            (json["variants"] as? List<MutableMap<String, Any>>)?.forEach { variant ->
                (variant["dependencies"] as? MutableList<Map<String, Any>>)?.removeAll { it["group"] == rootProject.name }
            }
            writer().use { it.write(JsonOutput.prettyPrint(JsonOutput.toJson(json))) }
        }
    }
}

tasks.named("generateMetadataFileForMavenAarPublication") {
    finalizedBy("removeDependenciesFromModuleFile")
}
