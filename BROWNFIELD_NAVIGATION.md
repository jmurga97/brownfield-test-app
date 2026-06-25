# Brownfield Navigation — Múltiples flujos RN orquestados por el host nativo

Cómo partir una app React Native en **varias superficies independientes** (micro-apps) y
dejar que la **app nativa anfitriona (host)** orqueste la navegación entre ellas y hacia
pantallas nativas, usando un **TurboModule de navegación** propio. Continúa donde termina
[`BROWNFIELD_ANDROID.md`](./BROWNFIELD_ANDROID.md) (empaquetado del AAR) y
[`BROWNFIELD_IOS.md`](./BROWNFIELD_IOS.md): aquí ya damos por hecho que el AAR se consume
correctamente desde un host Android.

> Resultado esperado: el host muestra un **menú nativo** con dos botones; cada uno abre una
> superficie RN distinta (`ScreenA` / `ScreenB`) en su propia Activity; un botón dentro de
> `ScreenB` abre una **pantalla nativa** ("carga de fondos"); y el botón "ir a detalle" de
> `ScreenA` abre `ScreenB`. La tecla atrás de Android navega hacia atrás en todos los casos.

> **Alcance de esta guía:** Android. El refactor de JS (parte 1) es multiplataforma; el
> TurboModule nativo y las pantallas del host están implementados solo para Android.

---

## 0. El problema y la decisión de arquitectura

Una app RN normal es **una sola superficie**: `index.js` registra **un** componente y RN
es dueño de toda la navegación (p. ej. con `@react-navigation`). En brownfield eso no encaja:
el host nativo ya tiene su propia navegación, su back stack, sus pantallas. Queremos que RN
aporte **piezas** (flujos) que el host **inserta y orquesta** como si fueran pantallas nativas.

La idea central es registrar **varios** componentes raíz:

```js
AppRegistry.registerComponent(appName,  () => App);     // app cohesiva (para desarrollo)
AppRegistry.registerComponent('ScreenA', () => ScreenA); // flujo A, superficie independiente
AppRegistry.registerComponent('ScreenB', () => ScreenB); // flujo B, superficie independiente
```

- **`appName` (la app completa con react-navigation)** se mantiene para poder **desarrollar y
  probar** las pantallas juntas, en local, sin host (`bun run android`).
- **`ScreenA` / `ScreenB`** son superficies que el host monta por separado. **El host decide**
  cuándo abrir cada una y cómo se relacionan; RN no conoce el grafo de navegación.

> **Concepto clave — "surface" vs "app":** una *surface* es un árbol React montado sobre un
> `ReactHost`. Un mismo `ReactHost` (un único runtime JS, Hermes, bundle) puede tener **varias
> surfaces vivas a la vez**. Registrar varios componentes con `AppRegistry` y montarlos con
> `createView(moduleName)` es exactamente eso: varias raíces sobre el mismo motor.

### Modelo elegido: una Activity por superficie + back stack de Android

```
┌──────────────────────────────────────────────────────────────┐
│  Host nativo (Android)                                         │
│                                                                │
│  MainActivity (Compose)   ── botón A ──▶ ReactScreenActivity("ScreenA")  ─┐
│  "menú"                   ── botón B ──▶ ReactScreenActivity("ScreenB")   │
│                                                                          │ │
│   ▲ back                         ▲ back            ▲ back                 │ │
│   └──────────────┬───────────────┘                │                      │ │
│                  │                                 │                      │ │
│                  │                       FundsLoadingActivity (Compose)   │ │
│                  │                       "carga de fondos"  ◀── navigate ─┘ │
│                  └───────────────────────────────────────────────── goBack ┘
│                                                                │
│  ReactNativeHostManager.initialize(...)  → 1 ReactHost compartido          │
└──────────────────────────────────────────────────────────────┘
```

Cada superficie RN vive dentro de **su propia Activity**. Así, "atrás" es simplemente el
**back stack de Android** (`finish()` de la Activity) — no hay que reimplementar una pila de
navegación en JS ni sincronizar dos pilas. El host es la única fuente de verdad de la navegación.

**¿Por qué no usar `@react-navigation` dentro de cada superficie?** Porque entonces tendrías
**dos** sistemas de navegación (el del host y el de RN) compitiendo por el back, los gestos y el
ciclo de vida. Mezclarlos es la principal fuente de bugs en brownfield. Aquí RN **no navega**:
le **pide al host** que navegue.

---

## 1. Las dos piezas que hacen falta

1. **Navegación RN → nativo (forward).** RN necesita decirle al host "abre la pantalla X".
   Eso requiere un **módulo nativo** (un TurboModule) que exponga `navigate(route)` a JS.
2. **Navegación nativo → RN (montar una superficie).** El host monta `ScreenA`/`ScreenB` con
   `ReactNativeBrownfield.shared.createView(activity, moduleName)`. No requiere módulo: es una
   API que ya da `react-native-brownfield`.
3. **Volver (back).** `goBack()` en el módulo hace `finish()` de la Activity actual. (También
   existe `ReactNativeBrownfield.popToNative()`, equivalente; aquí usamos nuestro módulo para
   tener una sola API de navegación.)

> **Decisión:** el módulo es un **TurboModule con codegen** (la vía "nativa" de la New
> Architecture), no un NativeModule legacy. Funciona igual de bien un legacy vía la capa de
> interop, pero el codegen es lo que querrás a largo plazo y es lo que documentamos aquí.

---

## 2. Refactor de React Native (multiplataforma)

El reto: el **mismo** componente de pantalla (p. ej. `HomeScreen`) debe funcionar **dentro de
la app cohesiva** (donde navega con react-navigation) **y** como superficie suelta (donde navega
pidiéndoselo al host). La solución es **no acoplar las pantallas a ningún navegador concreto**,
sino a una pequeña **abstracción** (un React Context) que cada host rellena a su manera.

### 2.1 La "costura" de navegación — [`src/navigation/HostNavContext.tsx`](./src/navigation/HostNavContext.tsx)

Define el contrato que una pantalla necesita, sin decir **quién** lo cumple:

```tsx
export type HostNav = {
  openDetails: () => void; // Home → Details
  openFunds: () => void;   // → "carga de fondos"
  goBack: () => void;      // ← volver
};
const HostNavCtx = createContext<HostNav | null>(null);
export const HostNavProvider = ...; // provider
export const useHostNav = () => { /* useContext + invariante */ };
```

Las pantallas (`HomeScreen`, `DetailsScreen`) consumen `useHostNav()` en lugar de
`useNavigation()`. **No saben** si las llamadas acaban en react-navigation o en el host nativo.

### 2.2 Dos implementaciones de la costura

- **App cohesiva** ([`App.tsx`](./App.tsx)): un wrapper toma `useNavigation()` y construye el
  `HostNav` con `navigate('Details')` / `navigate('Funds')` / `goBack()`. La app es autónoma y
  testeable en local (incluye una pantalla RN `Funds` de relleno que imita la nativa).
- **Superficies sueltas** ([`src/app/ScreenA.tsx`](./src/app/ScreenA.tsx),
  [`src/app/ScreenB.tsx`](./src/app/ScreenB.tsx)): el `HostNav` se respalda en el TurboModule:

  ```tsx
  const nav: HostNav = {
    openDetails: () => HostNavigation.navigate('ScreenB'),     // abre la otra superficie
    openFunds:   () => HostNavigation.navigate('FundsLoading'),// abre pantalla nativa
    goBack:      () => HostNavigation.goBack(),                 // finish() → menú
  };
  ```

> **Patrón "shell + costura".** [`src/app/AppShell.tsx`](./src/app/AppShell.tsx) reúne los
> providers comunes (gestos, safe-area, react-query, side-effects de i18n y `global.css`) para
> que cada superficie suelta los tenga. La app cohesiva ya los monta por su cuenta. Mantener el
> shell aparte evita duplicar setup y deja claro qué necesita **cada** raíz React.

### 2.3 El spec del TurboModule — [`src/native/specs/NativeHostNavigation.ts`](./src/native/specs/NativeHostNavigation.ts)

El codegen de RN genera la clase nativa abstracta a partir de este fichero TS:

```ts
import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';
export interface Spec extends TurboModule {
  navigate(route: string): void;
  goBack(): void;
}
export default TurboModuleRegistry.getEnforcing<Spec>('HostNavigation');
```

Requisitos del codegen (fáciles de olvidar):
- El fichero **debe** llamarse `Native<Algo>.ts` y exportar `interface Spec extends TurboModule`.
- Hay que declarar `codegenConfig` en `package.json` apuntando a la carpeta del spec:

  ```json
  "codegenConfig": {
    "name": "BrownfieldAppSpecs",
    "type": "modules",
    "jsSrcsDir": "./src/native/specs",
    "android": { "javaPackageName": "com.example.brownfieldapptest.specs" }
  }
  ```

  El codegen generará `NativeHostNavigationSpec` (nombre del fichero **+ `Spec`**) en el paquete
  `javaPackageName`. **Ese paquete y nombre son los que importarás desde Kotlin.**

### 2.4 El wrapper que SÍ usan las pantallas — [`src/native/HostNavigation.ts`](./src/native/HostNavigation.ts)

```ts
import { TurboModuleRegistry } from 'react-native';
import type { Spec } from './specs/NativeHostNavigation';
const native = TurboModuleRegistry.get<Spec>('HostNavigation'); // ⟵ get, NO getEnforcing
export const HostNavigation = {
  isAvailable: native != null,
  navigate: (route: string) => native?.navigate(route),
  goBack: () => native?.goBack(),
};
```

> **⚠️ El detalle más importante de todo el refactor.** El `index.js` importa `ScreenA`/`ScreenB`,
> que referencian este wrapper. En la **app standalone** (`bun run android`), el módulo
> `:app` **no registra** nuestro TurboModule (solo autolinka los de `node_modules`). Si
> resolviéramos con `getEnforcing` en tiempo de import, **la app petaría al arrancar**. Por eso:
> - El `default` del spec (`getEnforcing`) existe **solo para el codegen** y **no se importa en
>   ningún sitio**.
> - El wrapper resuelve con `TurboModuleRegistry.get` (devuelve `null` si no existe) y **protege**
>   las llamadas con `?.`. Así la app cohesiva sigue funcionando sin el módulo, y el host —que sí
>   lo registra— lo usa con normalidad.

### 2.5 Registrar las tres superficies — [`index.js`](./index.js)

```js
AppRegistry.registerComponent(appName, () => App);
AppRegistry.registerComponent('ScreenA', () => ScreenA);
AppRegistry.registerComponent('ScreenB', () => ScreenB);
```

> Los nombres `'ScreenA'`/`'ScreenB'` son el **contrato** con el host: son tanto el `moduleName`
> que pasa `createView(...)` como el `route` que entiende el handler nativo. Manténlos sincronizados.

---

## 3. El TurboModule nativo (dentro del AAR)
Ficheros en `android/brownfieldapptest/src/main/java/com/example/brownfieldapptest/`.

### 3.1 La costura de desacople — [`HostNavigator.kt`](./android/brownfieldapptest/src/main/java/com/example/brownfieldapptest/HostNavigator.kt)

**Problema:** el módulo vive **dentro del AAR**, que **no puede** referenciar las Activities del
host (`FundsLoadingActivity` está en la app, no en la librería). **Solución:** el módulo no
navega; **reenvía** el nombre de ruta a un handler que el host registra.

```kotlin
object HostNavigator {
    var handler: ((activity: Activity, route: String) -> Unit)? = null
    fun dispatch(activity: Activity, route: String) { handler?.invoke(activity, route) }
}
```

> Es una **inversión de dependencias**: la librería define el *qué* (rutas) y el host inyecta el
> *cómo* (qué Activity abrir). Es lo que hace la librería **reutilizable en cualquier host** sin
> recompilarla.

### 3.2 El módulo — [`HostNavigationModule.kt`](./android/brownfieldapptest/src/main/java/com/example/brownfieldapptest/HostNavigationModule.kt)

Extiende la clase **generada por el codegen** e implementa los métodos:

```kotlin
import com.example.brownfieldapptest.specs.NativeHostNavigationSpec // ⟵ paquete del codegenConfig

class HostNavigationModule(reactContext: ReactApplicationContext) :
    NativeHostNavigationSpec(reactContext) {
    override fun getName() = NAME

    @ReactMethod override fun navigate(route: String) {
        val activity = currentActivity ?: return
        activity.runOnUiThread { HostNavigator.dispatch(activity, route) }
    }
    @ReactMethod override fun goBack() {
        currentActivity?.let { a -> a.runOnUiThread { a.finish() } }
    }
    companion object { const val NAME = "HostNavigation" }
}
```

### 3.3 El package — [`HostNavigationPackage.kt`](./android/brownfieldapptest/src/main/java/com/example/brownfieldapptest/HostNavigationPackage.kt)

```kotlin
class HostNavigationPackage : ReactPackage {
    override fun createNativeModules(ctx: ReactApplicationContext) =
        mutableListOf<NativeModule>(HostNavigationModule(ctx))
    override fun createViewManagers(ctx: ReactApplicationContext) = emptyList<...>()
}
```

> **Por qué un `ReactPackage` "a secas" basta para un TurboModule.** En RN 0.84
> (bridgeless / New Arch), el gestor de TurboModules descubre los módulos devueltos por
> `createNativeModules`. No hace falta `BaseReactPackage` ni `ReactModuleInfoProvider`. Lo
> confirmamos mirando cómo registra el **propio `react-native-brownfield`** su TurboModule:
> exactamente así. (Si tu versión de RN se queja, ese es el plan B: migrar a `BaseReactPackage`
> con `isTurboModule = true`.)

### 3.4 Registrar el package — [`ReactNativeHostManager.kt`](./android/brownfieldapptest/src/main/java/com/example/brownfieldapptest/ReactNativeHostManager.kt)

El autolinking **solo** ve los módulos de `node_modules`. El nuestro es propio, así que lo
añadimos a mano:

```kotlin
val packages = PackageList(application).packages.toMutableList()
packages.add(HostNavigationPackage())
ReactNativeBrownfield.initialize(application, packages, onJSBundleLoaded)
```

---

## 4. El host Android
Ficheros en `app/src/main/java/com/example/brownfieldandroidhost/` del proyecto host.

### 4.1 Menú nativo — `MainActivity` (Compose)
Deja de hostear RN directamente; ahora es un menú con dos botones que lanzan Activities:

```kotlin
Button(onClick = { startActivity(ReactScreenActivity.intent(this, "ScreenA")) }) { Text("Abrir Pantalla A") }
Button(onClick = { startActivity(ReactScreenActivity.intent(this, "ScreenB")) }) { Text("Abrir Pantalla B") }
```

### 4.2 Activity reutilizable que monta RN — `ReactScreenActivity`

```kotlin
class ReactScreenActivity : AppCompatActivity() {              // ⟵ debe ser FragmentActivity
    override fun onCreate(s: Bundle?) {
        super.onCreate(s)
        val moduleName = intent.getStringExtra("moduleName") ?: "BrownfieldApp"
        setContentView(ReactNativeBrownfield.shared.createView(this, moduleName))
    }
    companion object { fun intent(c: Context, m: String) = Intent(c, ReactScreenActivity::class.java).putExtra("moduleName", m) }
}
```

> Una **sola** Activity sirve para todas las superficies: el `moduleName` viene por *intent extra*.
> `createView` exige `FragmentActivity`/`AppCompatActivity` y un tema Material3 (ver
> `BROWNFIELD_ANDROID.md`, sección 6).

### 4.3 Destino nativo — `FundsLoadingActivity` (Compose)
Una Activity mínima: solo `Text("carga de fondos")`.

### 4.4 Conectar las rutas — `App.onCreate` (Application)

```kotlin
ReactNativeHostManager.initialize(this) { println("JS bundle loaded") }
HostNavigator.handler = { activity, route ->
    when (route) {
        "ScreenA", "ScreenB" -> activity.startActivity(ReactScreenActivity.intent(activity, route))
        "FundsLoading"       -> activity.startActivity(Intent(activity, FundsLoadingActivity::class.java))
    }
}
```

> Aquí se cierra el círculo: el `route` que JS pasa a `navigate(...)` se mapea a una navegación
> nativa concreta. Cambiar el destino de un flujo es cambiar **una línea del host**, sin tocar JS
> ni recompilar el AAR.

### 4.5 Manifest
Declarar `ReactScreenActivity` y `FundsLoadingActivity` (`exported="false"`, tema Material3).
`MainActivity` sigue siendo el `LAUNCHER`. `INTERNET` + `usesCleartextTraffic` ya estaban (Metro).

---

## 5. Flujos de navegación (mapa mental)

| Acción del usuario | Origen | Llamada | Qué pasa |
|---|---|---|---|
| Pulsa "Abrir Pantalla A/B" | Menú nativo | `startActivity(ReactScreenActivity)` | Monta surface `ScreenA`/`ScreenB` |
| "Ir a detalle" (en Home) | ScreenA (RN) | `HostNavigation.navigate('ScreenB')` | Host abre surface `ScreenB` encima |
| "Ir a carga de fondos" | ScreenB (RN) | `HostNavigation.navigate('FundsLoading')` | Host abre `FundsLoadingActivity` encima |
| Volver / botón atrás | cualquiera | `HostNavigation.goBack()` o tecla atrás | `finish()` → Activity anterior |

En la **app cohesiva** (`bun run android`) las mismas acciones navegan por react-navigation
(`Home → Details → Funds`), sin host. Misma UI, misma costura, distinto motor.

---

## 6. Procedimiento reproducible (de cero, para otra app)

```text
# --- React Native (multiplataforma) ---
1) Crea la costura de navegación: un Context con los métodos que tus pantallas necesitan
   (useHostNav). Refactoriza las pantallas para que usen useHostNav en vez de useNavigation.
2) Crea el "shell" de providers reutilizable (AppShell) e impórtalo en cada superficie.
3) Registra N componentes en index.js: el "appName" (app cohesiva con react-navigation, para
   desarrollo) + uno por superficie (ScreenA, ScreenB, …). Cada superficie = AppShell + costura
   respaldada por el TurboModule + la pantalla.
4) Define el spec del TurboModule en src/native/specs/Native<Nombre>.ts (interface Spec).
5) Añade codegenConfig en package.json (name/type:modules/jsSrcsDir/android.javaPackageName).
6) Crea el wrapper JS que resuelve con TurboModuleRegistry.get (NULLABLE) y protege con ?.
   ⟵ imprescindible para que la app standalone no pete al importar las superficies.

# --- Nativo (dentro del AAR) ---
7) HostNavigator (object con `handler`): desacopla la librería de las pantallas del host.
8) <Nombre>Module: extiende la clase generada (<Native...>Spec del paquete del codegenConfig),
   implementa navigate/goBack (@ReactMethod), getName() = NAME.
9) <Nombre>Package: ReactPackage normal devolviendo el módulo en createNativeModules.
10) Regístralo a mano en ReactNativeHostManager: PackageList(...).toMutableList() + add(Package()).
11) Republica el AAR (ver BROWNFIELD_ANDROID.md): debe regenerar el Spec y compilar el módulo.

# --- Host nativo ---
12) Menú (Activity) con un botón por superficie → startActivity(ReactScreenActivity(moduleName)).
13) ReactScreenActivity (AppCompatActivity) reutilizable: createView(moduleName) desde un extra.
14) Una Activity por cada destino nativo (p. ej. FundsLoadingActivity).
15) En Application.onCreate: HostNavigator.handler = { activity, route -> when(route){...} }.
16) Declara las Activities nuevas en el AndroidManifest (tema Material3).
```

**Regla de oro de portabilidad:** lo único específico de **tu** app son (a) los **nombres de
ruta/módulo** (`ScreenA`, `FundsLoading`, …) y (b) el **`when(route)`** del host. Todo lo demás
(costura, shell, wrapper nullable, module/package, registro) es **mecánico** y se copia tal cual.

---

## 7. Troubleshooting (fallos probables y su causa)

### 7.1 `getEnforcing(...): 'HostNavigation' could not be found` al arrancar `bun run android`
**Causa:** algún import resuelve el TurboModule de forma **estricta** (`getEnforcing`) en un build
que no registra el módulo (la app standalone). **Solución:** que **nada** importe el `default` del
spec; usa el wrapper con `TurboModuleRegistry.get` (nullable) y `?.` (sección 2.4). El `default`
del spec existe solo para el codegen.

### 7.2 Kotlin no compila: `unresolved reference: NativeHostNavigationSpec`
**Causa:** el codegen no generó la clase abstracta del spec. Comprueba:
- `codegenConfig` está en `package.json` y `jsSrcsDir` apunta a la carpeta correcta.
- El fichero TS se llama `Native<Algo>.ts` y exporta `interface Spec extends TurboModule`.
- El `import` en Kotlin usa **exactamente** el `android.javaPackageName` + `<NombreFichero>Spec`.
- Tras cambiarlo, **republica** el AAR (no basta recompilar el host). Si persiste, mira que la
  tarea de codegen del plugin `com.facebook.react` corra en el módulo library; el `Spec` aparece en
  `android/brownfieldapptest/build/generated/source/codegen/java/<paquete>/`.

### 7.3 La app cohesiva (`appName`) ya no compila / pantallas en blanco
**Causa típica:** una pantalla sigue llamando a `useNavigation()` (react-navigation) pero ahora se
monta como superficie suelta sin `NavigationContainer`. **Solución:** que **todas** las pantallas
usen `useHostNav()`; el `NavigationContainer` solo vive en la app cohesiva, y allí la costura se
respalda con react-navigation.

### 7.4 `navigate('X')` no hace nada
- ¿`HostNavigation.isAvailable` es `false`? Entonces el módulo no está registrado: revisa el
  `packages.add(HostNavigationPackage())` en `ReactNativeHostManager` y **republica** el AAR.
- ¿El `route` no está en el `when(route)` del host? Una rama no contemplada es un **no-op**
  silencioso. Añádela en `HostNavigator.handler`.
- ¿`currentActivity` es `null`? `navigate` necesita una Activity en primer plano; ocurre si lo
  llamas demasiado pronto (antes de que la surface esté montada).

### 7.5 `createView` lanza `ClassCastException`/crash de tema
**Causa:** la Activity que hostea RN no es `FragmentActivity` o no usa un tema **Material3**.
`ReactScreenActivity` debe extender `AppCompatActivity` y declararse con
`Theme.Material3.DayNight.NoActionBar` (ver `BROWNFIELD_ANDROID.md`, error de `createView`).

### 7.6 Atrás no vuelve a la pantalla esperada
**Causa:** modelo de back stack mal entendido. Cada `navigate` hace `startActivity` (apila una
Activity **encima**); cada `goBack`/tecla atrás hace `finish()` (desapila). Si quieres que B vuelva
a A, A debe seguir viva en la pila (no la termines al abrir B). Evita `launchMode="singleTask"`/
`singleInstance` en `ReactScreenActivity`, que romperían el apilado.

### 7.7 `Feature flags cannot be overridden more than once` al iniciar
No es de navegación, pero aparece al tocar `ReactNativeHostManager`: no llames a
`loadReactNative()` además de `ReactNativeBrownfield.initialize(...)` (este último ya carga la New
Architecture). Ver `BROWNFIELD_ANDROID.md`, **Error #6**.

### 7.8 Cambié JS/Kotlin pero el host no ve los cambios
- **JS:** las superficies cargan desde **Metro** en debug; recarga (R/R) o reinicia Metro. No hace
  falta republicar el AAR por cambios de JS en debug.
- **Kotlin del módulo / spec / registro:** sí hay que **republicar el AAR** y reconstruir el host
  con `--refresh-dependencies` (la versión `0.0.1-local` se cachea por no ser SNAPSHOT). Ver
  `BROWNFIELD_ANDROID.md`, sección 6.

---

## 8. Ideas para extender
- **Pasar parámetros**: amplía el spec a `navigate(route: string, params: Object)` (o un JSON
  string) y léelos en el `intent`. Mantén el spec mínimo y tipado.
- **Resultados RN → nativo / nativo → RN**: usa `ReactNativeBrownfield.postMessage` / `onMessage`
  (ya disponibles) para devolver datos, en vez de ampliar el módulo.
- **iOS**: replica el patrón con un TurboModule en Swift + pantallas SwiftUI y un menú equivalente;
  el refactor de JS (parte 2) ya es válido tal cual.
