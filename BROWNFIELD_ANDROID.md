# Brownfield Android con Rock — Guía de empaquetado y errores resueltos

Cómo convertir una app **React Native CLI (bare, sin Expo)** en un **AAR** (con todas
las dependencias RN embebidas) para integrarla en una app Android nativa existente,
usando [Rock](https://www.rockjs.dev/) (`package:aar`) + el **brownfield-gradle-plugin**
de Callstack. Documenta **cada error** que apareció y su **solución concreta**, para
reproducirlo en otros entornos y otras apps.

> Resultado esperado: `bun run package:aar` termina con `Success 🎉` y `bun run
> publish-local:aar` publica el AAR en `~/.m2/repository/com/example/brownfieldapptest/0.0.1-local/`
> (`*-release.aar` ~52M con las deps RN embebidas, `*-debug.aar`, `.pom`, `.module`).

---

## 0. Contexto y versiones

Estos fixes son específicos de combinaciones **bleeding-edge**. Si tus versiones difieren,
puede que algún workaround sobre o falte. Entorno verificado:

| Componente | Versión |
|---|---|
| React Native | 0.84.1 (New Architecture, Hermes) |
| React | 19.2.3 |
| Android Gradle Plugin / Gradle | AGP 8.x / **Gradle 9.0.0** |
| compileSdk / minSdk | 36 / 24 |
| JDK | 17 (Homebrew `openjdk@17`) |
| Node | 24 (vía nvm) — **clave**, ver errores #1/#2 |
| Gestor de paquetes | bun |
| Rock CLI | 0.13.4 (vía `bunx`, casa con `@rock-js/*` 0.13.x) |
| `com.callstack.react:brownfield-gradle-plugin` | 0.6.2 |
| `@callstack/react-native-brownfield` | 3.13.1 (API v2, RN ≥0.81) |

Librerías nativas presentes (relevantes a los errores): `react-native-gesture-handler`,
`react-native-reanimated` + `react-native-worklets`, `react-native-screens`,
`react-native-svg`, `@react-native-firebase/*`.

**Nombres usados en esta guía** (sustitúyelos por los tuyos):
- App module: `:app` (package `com.brownfieldapp`)
- **Library module** que se empaqueta (= `reactnativeapp` de la guía de Rock): `:brownfieldapptest`
  (namespace `com.example.brownfieldapptest`)
- Coordenada Maven publicada: `com.example:brownfieldapptest:0.0.1-local`

---

## 1. Resumen del flujo (pasos 2–9 de la guía de Rock)

1. **Plugin AAR**: classpath del `brownfield-gradle-plugin` + plugins en el módulo library.
2. **Deps RN**: `react-android` + `hermes-android` como `api(...)` (se embeben en el AAR).
3. **`@callstack/react-native-brownfield`** (ya instalado).
4. **`ReactNativeHostManager.kt`**: wrapper que inicializa RN desde un `Application`.
5. **BuildConfig**: flags `IS_*` + `publishing.multipleVariants`.
6. **`maven-publish`**: publication `mavenAar` + limpieza de POM/`module.json`.
7. **`rock.config.mjs`** con `pluginBrownfieldAndroid()`.
8. **`rock package:aar`** + **`rock publish-local:aar`**.

El "trabajo real" fueron los **errores de la sección 3** (sobre todo #1/#2: el IDE no
encuentra `node`/`npx`) y las **adaptaciones de la guía** (sección 4).

---

## 2. Configuración aplicada (lo que quedó)

### 2.1 `package.json` — scripts Rock (vía bunx, sin instalar global)
```jsonc
"scripts": {
  "package:aar":       "bunx rock@0.13.4 package:aar --variant Release --module-name brownfieldapptest",
  "publish-local:aar": "bunx rock@0.13.4 publish-local:aar --module-name brownfieldapptest"
}
```
> `--module-name` es el nombre del **módulo library**, no el de la app.

### 2.2 `rock.config.mjs` (raíz)
```js
import { pluginBrownfieldAndroid } from '@rock-js/plugin-brownfield-android';
export default { plugins: [pluginBrownfieldAndroid()] };
// (en este repo conviven también pluginBrownfieldIos())
```

### 2.3 `android/settings.gradle` — autolinking robusto en IDE (error #1)
```groovy
def isWindows = System.getProperty('os.name').toLowerCase().contains('windows')
extensions.configure(com.facebook.react.ReactSettingsExtension) { ex ->
  if (isWindows) {
    ex.autolinkLibrariesFromCommand()
  } else {
    ex.autolinkLibrariesFromCommand([
      'bash', '-c',
      'export NVM_DIR="$HOME/.nvm"; [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1; exec npx @react-native-community/cli config'
    ])
  }
}
```

### 2.4 `android/build.gradle` (root) — classpath del plugin + node-less sync (errores #2 y plugin)
```groovy
buildscript {
  dependencies {
    // ...
    classpath("com.callstack.react:brownfield-gradle-plugin:0.6.2")
  }
}
apply plugin: "com.facebook.react.rootproject"

// Evita resolver react-native vía `node` en sync (error #2):
def reactNativeNodeModulesDir = file("${rootDir}/../node_modules/react-native").absolutePath
allprojects { ext.REACT_NATIVE_NODE_MODULES_DIR = reactNativeNodeModulesDir }
```

### 2.5 `android/brownfieldapptest/build.gradle.kts` (módulo library — el grueso de la guía)
```kotlin
import groovy.json.JsonOutput
import groovy.json.JsonSlurper

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
    id("com.facebook.react")
    id("com.callstack.react.brownfield")
    `maven-publish`
}

react { autolinkLibrariesWithApp() }

android {
    namespace = "com.example.brownfieldapptest"
    compileSdk = 36
    defaultConfig {
        minSdk = 24
        buildConfigField("boolean", "IS_EDGE_TO_EDGE_ENABLED", properties["edgeToEdgeEnabled"].toString())
        buildConfigField("boolean", "IS_NEW_ARCHITECTURE_ENABLED", properties["newArchEnabled"].toString())
        buildConfigField("boolean", "IS_HERMES_ENABLED", properties["hermesEnabled"].toString())
    }
    buildFeatures { buildConfig = true }          // ← imprescindible (error #4)
    publishing { multipleVariants { allVariants() } }
}

dependencies {
    // Versiones EXACTAS que resuelve la app (no las del ejemplo de la guía) — ver error #3
    api("com.facebook.react:react-android:0.84.1")
    api("com.facebook.hermes:hermes-android:250829098.0.9")

    // Deps externas de los módulos nativos autolinkados, declaradas como `api` para que
    // queden en el POM y el host las herede transitivamente — ver error #7. Versiones
    // sacadas de `./gradlew :app:dependencies --configuration releaseRuntimeClasspath`.
    // (Esta lista es la de ESTE proyecto; la tuya depende de tus librerías nativas.)
    api("androidx.appcompat:appcompat:1.7.1")
    api("com.google.android.material:material:1.13.0")
    api("androidx.fragment:fragment-ktx:1.8.9")
    api("androidx.transition:transition-ktx:1.7.0")
    api("androidx.coordinatorlayout:coordinatorlayout:1.2.0")
    api("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
    api("androidx.core:core-ktx:1.17.0")
    api("androidx.browser:browser:1.4.0")                 // react-native-inappbrowser-reborn
    api("androidx.room:room-runtime:2.7.2")               // async-storage (legacy storage)
    api("androidx.room:room-ktx:2.7.2")
    api("com.dynatrace.agent:agent-android:8.339.1.1004") // @dynatrace/react-native-plugin
    api("org.greenrobot:eventbus:3.3.1")                  // react-native-inappbrowser-reborn
    api("com.android.installreferrer:installreferrer:1.1.2") // react-native-device-info
    api(platform("com.google.firebase:firebase-bom:34.14.0")) // @react-native-firebase/*
    api("com.google.firebase:firebase-common")
    api("com.google.firebase:firebase-analytics")
    api("com.google.firebase:firebase-config")
    api("com.google.android.gms:play-services-auth:21.5.0")
}

publishing {
    publications {
        create<MavenPublication>("mavenAar") {
            groupId = "com.example"; artifactId = "brownfieldapptest"; version = "0.0.1-local"
            afterEvaluate { from(components.getByName("default")) }
            pom { withXml {
                // Quita del POM las deps RN third-party (van embebidas en el AAR)
                val deps = (asNode().get("dependencies") as groovy.util.NodeList).first() as groovy.util.Node
                deps.children().filterIsInstance<groovy.util.Node>()
                    .filter { (it.get("groupId") as groovy.util.NodeList).text() == rootProject.name }
                    .forEach { deps.remove(it) }
            } }
        }
    }
    repositories { mavenLocal() }
}

val moduleBuildDir: Directory = layout.buildDirectory.get()
tasks.register("removeDependenciesFromModuleFile") {            // misma limpieza para module.json
    doLast {
        file("$moduleBuildDir/publications/mavenAar/module.json").run {
            val json = inputStream().use { JsonSlurper().parse(it) as Map<String, Any> }
            (json["variants"] as? List<MutableMap<String, Any>>)?.forEach { v ->
                (v["dependencies"] as? MutableList<Map<String, Any>>)?.removeAll { it["group"] == rootProject.name }
            }
            writer().use { it.write(JsonOutput.prettyPrint(JsonOutput.toJson(json))) }
        }
    }
}
tasks.named("generateMetadataFileForMavenAarPublication") { finalizedBy("removeDependenciesFromModuleFile") }
```

### 2.6 `android/brownfieldapptest/src/main/java/com/example/brownfieldapptest/ReactNativeHostManager.kt` (paso 5)
```kotlin
package com.example.brownfieldapptest

import android.app.Application
import com.callstack.reactnativebrownfield.OnJSBundleLoaded
import com.callstack.reactnativebrownfield.ReactNativeBrownfield
import com.facebook.react.PackageList

object ReactNativeHostManager {
    fun initialize(application: Application, onJSBundleLoaded: OnJSBundleLoaded? = null) {
        // NO llames aquí a `ReactNativeApplicationEntryPoint.loadReactNative(application)`:
        // `ReactNativeBrownfield.initialize` ya hace SoLoader.init() +
        // DefaultNewArchitectureEntryPoint.load() por dentro. Hacer ambos sobrescribe
        // los feature flags de la New Architecture dos veces y crashea al arrancar
        // ("Feature flags cannot be overridden more than once"). Ver error #6.
        val packageList = PackageList(application).packages
        ReactNativeBrownfield.initialize(application, packageList, onJSBundleLoaded)
    }
}
```
> **Importante (brownfield ≥3.13 / RN ≥0.84):** la guía oficial de Rock incluye
> `loadReactNative(application)` en este wrapper. En estas versiones eso provoca el crash
> de **error #6**. `ReactNativeBrownfield.initialize` es **autosuficiente** (inicializa
> SoLoader y la New Architecture). Mantén el wrapper como arriba: solo `PackageList` +
> `ReactNativeBrownfield.initialize`.

---

## 3. Errores y soluciones (en orden de aparición)

### Error #0 — El proyecto no es un proyecto Rock
**Síntoma:** la guía asume Rock; `rock package:aar` no existe.
**Causa:** proyecto creado con el RN Community CLI.
**Solución:** adoptar Rock **sin instalación global** con `bunx rock@<versión>` en scripts (2.1) + `rock.config.mjs` (2.2). Pinea la versión a la de tus plugins `@rock-js/*`.
**Por qué:** `package:aar`/`publish-local:aar` los registra `pluginBrownfieldAndroid`.

### Error #1 — `Cannot run program 'npx'` al sincronizar Gradle en el IDE
**Síntoma (Android Studio / IntelliJ, al abrir `android/`):**
```
A problem occurred evaluating settings 'android'.
> A problem occurred starting process 'command 'npx''
  Cannot run program "npx" (in directory ".../android"): error=2 (No such file or directory)
```
**Causa:** el IDE lanza Gradle **sin el PATH del shell de login**. En macOS `launchctl getenv PATH` está vacío → las apps de GUI solo ven `/usr/bin:/bin:/usr/sbin:/sbin`; `node`/`npx` de nvm (`~/.nvm/...`) no están ahí. El `settings.gradle` de RN llama `npx @react-native-community/cli config` para el autolinking.
**Solución:** envolver el comando de autolinking en `bash -c` que cargue nvm (sección 2.3).
**Por qué:** `bash -c` re-resuelve el PATH de nvm en cada invocación; indep. de la versión de Gradle/Node y per-proyecto.
**OJO — `/usr/local/bin` NO sirve:** está en `/etc/paths` (shells) pero **no** en el PATH de la GUI, y en Apple Silicon ni existe ni es escribible sin sudo. Symlinkear ahí no arregla nada.
**Verificado:** `env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin JAVA_HOME=… ./gradlew help` → `BUILD SUCCESSFUL`.

### Error #2 — `Cannot run program 'node'` evaluando `:react-native-gesture-handler`
**Síntoma (distinto a #1, aparece *después* de arreglar `npx`):**
```
A problem occurred evaluating project ':react-native-gesture-handler'.
> A problem occurred starting process 'command 'node''
  Cannot run program "node" (in directory ".../android"): error=2
```
**Causa:** `gesture-handler`, `reanimated`, `screens`, `svg` y `worklets` resuelven la ruta
de react-native **en config/sync time** con `commandLine("node", "--print", "require.resolve('react-native/package.json')")`.
Eso **no** pasa por el autolinking, así que el `bash -c` de #1 no lo cubre.
**Solución:** las 5 libs comprueban primero el ext `REACT_NATIVE_NODE_MODULES_DIR` y se
saltan la llamada a `node`. Se define en `android/build.gradle` con una ruta relativa, sin
node, para **todos** los proyectos (sección 2.4):
```groovy
def d = file("${rootDir}/../node_modules/react-native").absolutePath
allprojects { ext.REACT_NATIVE_NODE_MODULES_DIR = d }
```
**Por qué `allprojects`:** unas libs lo leen de `rootProject.ext` (`safeExtGet`:
gesture-handler, svg) y otras del ext del proyecto `:app` (`safeAppExtGet`: reanimated,
screens, worklets). `allprojects` cubre ambos.
**Verificado:** `env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin … ./gradlew help` → `BUILD SUCCESSFUL` (cero node en PATH). Esto arregla el **SYNC**.
**Alcance — el BUILD del IDE aún necesita node en PATH:** reanimated/worklets corren
`validate-*.js` con node en `preBuild` (lazy `providers.exec`, build-time) y el bundling JS
también. `ignoreExitValue` no atrapa el fallo de *arranque* del proceso. Opciones para
builds desde el IDE: (a) lanzar Android Studio desde una terminal con node en PATH
(`open -a "Android Studio" android`), (b) build por CLI `bun run android`, (c) un LaunchAgent
que ponga node en el PATH de la GUI (sin sudo, persiste al re-login).

### Error #3 — Versiones de `react-android`/`hermes-android` desfasadas en la guía
**Síntoma:** la guía pone `react-android:0.83.0` y `hermes-android:0.14.0`; con RN 0.84.1 no casan / no resuelven.
**Causa:** las coordenadas y versiones cambian por release; el `hermes-android` de RN 0.83+ vive en el grupo `com.facebook.hermes` con una versión propia (no la del engine).
**Solución:** sacar las versiones **reales** del build de la app:
```bash
./gradlew :app:dependencies --configuration releaseRuntimeClasspath \
  | grep -Ei 'facebook.(react|hermes):(react|hermes)-android'
# → com.facebook.react:react-android:0.84.1
# → com.facebook.hermes:hermes-android:250829098.0.9   (¡no 0.15.1, que es el engine!)
```
y usarlas en `api(...)`.
**Por qué:** el plugin RN remapea el viejo coord `com.facebook.react:hermes-android` al nuevo; el AAR debe declarar exactamente lo que la app resuelve.

### Error #4 — `buildConfigField` no genera nada (BuildConfig ausente)
**Síntoma:** el paso 6 añade `buildConfigField(...)` pero `BuildConfig.IS_HERMES_ENABLED` etc. no existen al compilar.
**Causa:** en AGP moderno `buildConfig` está **desactivado por defecto** en librerías; sin habilitarlo, `buildConfigField` es un no-op silencioso.
**Solución:** `android { buildFeatures { buildConfig = true } }` (la guía lo omite).

### Error #5 (adaptación) — El módulo era Groovy, la guía es `.kts`
**Síntoma:** el bloque de publishing (POM `withXml`, `module.json`) viene en Kotlin DSL; el módulo `brownfieldapptest` venía como `build.gradle` (Groovy) template de Android Studio, con deps `com.android.support`/espresso que chocan con AndroidX.
**Solución:** renombrar a **`build.gradle.kts`** y pegar la guía casi literal (mezclar Groovy en root + kts por-módulo es válido). Borrar las deps template y `src/test`/`src/androidTest`.
**Por qué:** traducir el código de manipulación de `groovy.util.Node`/JSON a Groovy es propenso a errores; en `.kts` es copy-paste.

### Error #6 (consumo en host) — `Feature flags cannot be overridden more than once`
**Síntoma:** la app host **crashea al arrancar** (en `App.onCreate`), antes de cualquier UI:
```
java.lang.RuntimeException: Unable to create application ...App
Caused by: java.lang.RuntimeException: Feature flags cannot be overridden more than once
  at ...DefaultNewArchitectureEntryPoint.load(DefaultNewArchitectureEntryPoint.kt:101)
  at ...ReactNativeBrownfield$Companion.loadNativeLibsInternal
  at ...ReactNativeHostManager.initialize(ReactNativeHostManager.kt:..)
  at <host>.App.onCreate(App.kt:..)
```
**Causa:** el wrapper `ReactNativeHostManager` (sección 2.6) llamaba a **dos** inicializaciones
que cargan la New Architecture: `loadReactNative(application)` **y**
`ReactNativeBrownfield.initialize(...)`. En brownfield ≥3.13, `initialize` ya hace
`SoLoader.init()` + `DefaultNewArchitectureEntryPoint.load()` internamente
(verificable con `javap -p -c` sobre `ReactNativeBrownfield$Companion`). Dos llamadas a
`load()` ⇒ los feature flags se sobrescriben dos veces ⇒ crash.
**Solución:** quitar `loadReactNative(application)` del wrapper (sección 2.6). Como el AAR
embebe el wrapper, hay que **republicar**: `bun run publish-local:aar`.
**Por qué:** `ReactNativeBrownfield.initialize` es autosuficiente; el `loadReactNative`
de la guía oficial es redundante en estas versiones.
**Reproducible si:** RN ≥0.84 + `@callstack/react-native-brownfield` ≥3.13 (New Arch).

### Error #7 (consumo en host) — `NoClassDefFoundError` de deps externas (`androidx.room`, `Material3`, Firebase, Dynatrace…)
**Síntoma:** la app arranca y **carga el bundle de Metro**, pero el JS peta al inicializar
un módulo nativo (caja roja de Metro), p.ej.:
```
Exception in HostObject::get for prop 'RNAsyncStorage':
  java.lang.NoClassDefFoundError: Failed resolution of: Landroidx/room/RoomDatabase;
```
o, en `processDebugResources`, `resource style/Theme.Material3.DayNight.NoActionBar not found`.
A menudo le sigue `"<módulo JS>" has not been registered` — **consecuencia**, no la causa:
si un módulo nativo crashea al inicializarse, el runtime no queda listo y `registerComponent`
no se completa. Arregla la causa raíz (el `NoClassDefFoundError`).
**Causa:** el *fat AAR* **embebe las clases compiladas de cada módulo nativo** pero **no sus
dependencias maven externas** (`androidx.*`, `com.google.*`, `com.dynatrace.*`…), y la
limpieza del POM (sección 2.5/error de publicación) borra los módulos-proyecto
(`groupId == rootProject.name`), cortando el rastro hacia sus transitivas. En una app RN
normal el autolinking añade los módulos como project deps y Gradle resuelve sus transitivas;
al empaquetar como AAR ese camino se rompe para el consumidor.
**Solución (recomendada, una vez):** declarar esas deps externas como `api(...)` en el módulo
library (sección 2.5) y **republicar**. Así el POM del AAR las expone y **cualquier host las
hereda** sin parchear. Para obtener la lista exacta con versiones reales:
```bash
cd android && ./gradlew :app:dependencies --configuration releaseRuntimeClasspath
# y mira qué módulo declara cada una:
grep -rE "implementation ['\"](androidx|com\.google|com\.dynatrace|org\.)" node_modules/*/android/build.gradle
```
**Alternativa (parche por host):** añadir cada dep al `build.gradle` del host conforme
aparezcan los `NoClassDefFoundError`. Rápido pero hay que repetirlo en cada app nativa.
**OJO versiones:** usa las que resuelve tu app (p.ej. Room **2.7.2**, no una cualquiera): el
código generado por Room/anotaciones va embebido en el AAR y el runtime debe casar.
**Por qué `api` y no `implementation`:** `api` expone la dep en el POM/compile classpath del
consumidor; `implementation` no.

### Warning benigno — `Unable to strip the following libraries ... libreanimated.so`
**Síntoma:** durante `publish-local:aar`:
```
Unable to strip the following libraries, packaging them as they are:
libreanimated.so, libworklets.so, librnscreens.so, ...
```
**Causa:** el NDK no pudo hacer `strip` de unas `.so` prebuilt.
**Efecto:** ninguno funcional; el AAR queda algo más grande. Se puede ignorar.

---

## 4. Procedimiento reproducible (de cero, resumido)

```bash
# 0) Scripts Rock en package.json (2.1) + rock.config.mjs con pluginBrownfieldAndroid (2.2)
# 0) Asegura el módulo library (:brownfieldapptest) incluido en android/settings.gradle

# 1) settings.gradle: autolinking vía bash -c que carga nvm (error #1, sección 2.3)
# 2) android/build.gradle: classpath del brownfield-plugin + REACT_NATIVE_NODE_MODULES_DIR (errores #2, sección 2.4)

# 3) Módulo library como build.gradle.kts (sección 2.5):
#    - plugins: com.android.library, kotlin.android, com.facebook.react,
#               com.callstack.react.brownfield, `maven-publish`
#    - react { autolinkLibrariesWithApp() }
#    - api(react-android:<X>) + api(hermes-android:<Y>)  ← versiones reales (error #3)
#    - api(...) de las deps externas de los módulos nativos  ← error #7
#    - buildFeatures.buildConfig = true (error #4) + buildConfigField + multipleVariants
#    - publication mavenAar + limpieza POM/module.json
# 3) ReactNativeHostManager.kt SIN loadReactNative (sección 2.6, error #6)

# 3b) Saca la lista de deps externas directas (para los api(...) del paso 3):
cd android && ./gradlew :app:dependencies --configuration releaseRuntimeClasspath && cd ..
grep -rE "implementation ['\"](androidx|com\.google|com\.dynatrace|org\.)" node_modules/*/android/build.gradle

# 4) Verifica el ensamblado en aislado (capta errores de Gradle antes que los de Rock):
cd android && ./gradlew :brownfieldapptest:assembleRelease --console=plain && cd ..
#   → BUILD SUCCESSFUL; AAR en android/brownfieldapptest/build/outputs/aar/

# 5) Empaquetar y publicar con Rock:
bun run package:aar          # → Success 🎉
bun run publish-local:aar    # → publica en ~/.m2

# 6) Consumir desde el host (sección 6): mavenLocal + 1 dependencia, Application + wrapper,
#    AppCompatActivity + tema Material3 + createView(this, "<moduleName real>"),
#    manifest con INTERNET/cleartext. Metro + adb reverse + --refresh-dependencies.
```

> Recuerda exportar el entorno antes de los comandos Gradle/Rock (nvm + JDK 17):
> ```bash
> export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use default
> export JAVA_HOME="$(/usr/libexec/java_home -v 17)"   # o el openjdk@17 de Homebrew
> export LANG=en_US.UTF-8
> ```

---

## 5. Verificación

```bash
# AAR local
ls -lh ~/.m2/repository/com/example/brownfieldapptest/0.0.1-local/
#   brownfieldapptest-0.0.1-local-release.aar   (~52M, con deps RN embebidas)
#   brownfieldapptest-0.0.1-local-debug.aar     (~112M)
#   *.pom  *.module  maven-metadata-local.xml

# El POM/module deben CONSERVAR react-android/hermes-android/kotlin-stdlib,
# las deps externas declaradas como `api` (androidx.*, material, room, firebase,
# dynatrace…  — error #7) y NO contener deps del grupo == rootProject.name
# (los módulos RN van embebidos):
grep -E 'groupId|artifactId' ~/.m2/.../brownfieldapptest-0.0.1-local.pom
```

---

## 6. Consumir el AAR desde la app Android nativa (pasos 10–12)

> Verificado con un host **Kotlin + Jetpack Compose** (`MainActivity : ComponentActivity`,
> sin `activity_main.xml` ni `Application`). La guía oficial asume un host clásico
> (`AppCompatActivity` + fragment); abajo está la adaptación real para un host moderno.

### 6.1 Repositorio + dependencia
```groovy
// settings.gradle del host — mavenLocal PRIMERO (resuelve el AAR; react/hermes y las
// deps externas vienen de google()/mavenCentral()). Respeta FAIL_ON_PROJECT_REPOS.
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories { mavenLocal(); google(); mavenCentral() }
}
```
```groovy
// app/build.gradle del host — UNA sola dependencia. El AAR es autoconsumible:
// su POM declara las deps externas como `api` (ver error #7), así que NO hace falta
// añadir room/material/firebase/… a mano.
dependencies { implementation("com.example:brownfieldapptest:0.0.1-local") }
```

### 6.2 Inicializar RN en un `Application`
```kotlin
// app/src/main/java/.../App.kt
class App : Application() {
    override fun onCreate() {
        super.onCreate()
        ReactNativeHostManager.initialize(this) { println("JS bundle loaded") }
    }
}
```
```xml
<!-- AndroidManifest.xml -->
<uses-permission android:name="android.permission.INTERNET" /> <!-- dev server -->
<application
    android:name=".App"
    android:usesCleartextTraffic="true"  <!-- Metro por HTTP en debug -->
    ... >
```

### 6.3 Mostrar la UI de RN
**Firma real de `createView` (brownfield ≥3.13)** — distinta a la de la guía oficial,
confirmada con `javap`:
```
createView(activity: FragmentActivity, moduleName: String,
           wrapper: ReactDelegateWrapper? = null, bundle: Bundle? = null): FrameLayout
```
El primer argumento es un **`FragmentActivity`** (no un `Context`). Por eso la activity
debe extender `AppCompatActivity` (que ES `FragmentActivity`), no `ComponentActivity`:
```kotlin
// MainActivity.kt — RN a pantalla completa como root
class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // OJO: el moduleName es el de AppRegistry.registerComponent (app.json → "name"),
        // NO el placeholder "BrownFieldTest" de la guía.
        val rnView = ReactNativeBrownfield.shared.createView(this, "BrownfieldApp")
        setContentView(rnView)
    }
}
```
Como usamos `AppCompatActivity`, el **tema** de la activity debe descender de AppCompat:
```xml
<!-- res/values/themes.xml -->
<style name="Theme.<Host>" parent="Theme.Material3.DayNight.NoActionBar" />
```
(`Theme.Material3.*` lo aporta `com.google.android.material`, que llega transitivo del AAR.)

### 6.4 Ejecutar
```bash
# 1) Dev server (desde el proyecto RN):
npx rock start            # o: react-native start
# 2) Si es emulador, mapea Metro:
adb reverse tcp:8081 tcp:8081
# 3) Compila/lanza el host. Si republicaste el AAR con la MISMA versión, fuerza recarga:
./gradlew :app:assembleDebug --refresh-dependencies
```
> **`--refresh-dependencies` es clave** al iterar: `0.0.1-local` no es SNAPSHOT, así que
> Gradle cachea el AAR por versión y no ve los republicados hasta refrescar (o
> *Invalidate Caches* en Android Studio).

### 6.5 Alternativa: RN como `View` suelta (no full-screen)
```kotlin
val rnView = ReactNativeBrownfield.shared.createView(this, "BrownfieldApp")
// rnView es un FrameLayout; mételo donde quieras (Compose: AndroidView { rnView }).
```

---

## 7. Notas de portabilidad

- **#1 y #2** (IDE sin node/npx) son de **entorno** (IDE lanzado desde GUI + node en nvm):
  si lanzas el IDE desde una terminal con PATH completo, o tienes node en el PATH de la GUI,
  no aparecen. Los fixes son inocuos en cualquier caso.
- **#3** (versiones) **siempre** aplica: usa las que resuelva tu app, no las del ejemplo.
- **#4** (`buildConfig`) aplica con AGP moderno.
- **#5** es solo si tu módulo era un template Groovy; un módulo `.kts` nuevo lo evita.
- **#6** (doble `load()`) aplica con brownfield ≥3.13 + New Arch: mantén el wrapper sin
  `loadReactNative`. Si bajas de versión, revisa si `initialize` sigue siendo autosuficiente.
- **#7** (deps externas en el POM) **depende de tus librerías nativas**: la lista de la
  sección 2.5 es la de ESTE proyecto. Para otra app, regenérala con
  `./gradlew :app:dependencies --configuration releaseRuntimeClasspath` + el `grep` sobre
  `node_modules/*/android/build.gradle`. Añade solo las **directas** (sus transitivas vienen
  solas) con las versiones que resuelva tu app.
- Mantén **alineadas** las versiones de `rock` y `@rock-js/*`, y `react-native-brownfield`
  según la matriz de compatibilidad (RN ≥0.81 → v2).

### Checklist para replicar en otra app RN → AAR
1. Adopta Rock (errores #0–#2) y crea el módulo library `.kts` (#5) con `react { autolinkLibrariesWithApp() }`.
2. `api(react-android)` + `api(hermes-android)` con las versiones reales de tu app (#3).
3. `buildFeatures { buildConfig = true }` (#4) + publicación `mavenAar` con limpieza de POM/module.
4. Wrapper `ReactNativeHostManager` **sin** `loadReactNative` (#6).
5. `./gradlew :app:dependencies` → añade las deps externas directas como `api(...)` (#7).
6. `publish-local:aar` → verifica el POM (sección 5).
7. Host: `mavenLocal()` + 1 dependencia; `Application` que llama al wrapper; `AppCompatActivity`
   + tema Material3 + `createView(this, "<moduleName real>")`; manifest con `INTERNET` +
   `usesCleartextTraffic`. Lanza Metro + `adb reverse` + `--refresh-dependencies`.
- El `assembleRelease` desde cero compila NDK para las 4 ABIs (`armeabi-v7a, arm64-v8a,
  x86, x86_64`): ~10 min y varios GB. Reduce `reactNativeArchitectures` en `gradle.properties`
  si solo necesitas un subconjunto.
