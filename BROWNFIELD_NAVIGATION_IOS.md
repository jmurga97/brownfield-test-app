# Brownfield Navigation (iOS) — Múltiples flujos RN orquestados por el host nativo

El gemelo iOS de [`BROWNFIELD_NAVIGATION.md`](./BROWNFIELD_NAVIGATION.md) (que documenta el lado
Android). Aquí se da por hecho que los **XCFrameworks** ya se consumen correctamente desde un host
iOS (ver [`BROWNFIELD_IOS.md`](./BROWNFIELD_IOS.md)). El **refactor de JS** (la "parte 2" de la guía
Android: costura `HostNav`, `AppShell`, spec del TurboModule, wrapper nullable, `index.js`) es
**multiplataforma y se reutiliza tal cual** — no se repite aquí. Esta guía cubre solo lo **específico
de iOS**: el TurboModule en Objective-C++/Swift, el host SwiftUI/UIKit, y el bug de pantalla en
blanco que resolvimos.

> Resultado esperado: el host muestra un **menú nativo** (SwiftUI) con dos botones; cada uno abre
> una superficie RN distinta (`ScreenA` / `ScreenB`) empujada en un `UINavigationController`; un
> botón dentro de `ScreenB` abre una **pantalla nativa** ("carga de fondos"); y los botones de RN
> piden al host navegar/volver vía un TurboModule. El gesto/botón atrás de iOS hace pop del stack.

> **Alcance:** iOS. Lo único específico de tu app son (a) los **nombres de ruta/módulo**
> (`ScreenA`, `ScreenB`, `FundsLoading`) y (b) el **`switch route`** del host. Todo lo demás es
> mecánico.

---

## 0. El problema y la decisión de arquitectura

Idéntica a Android (ver `BROWNFIELD_NAVIGATION.md` §0): RN aporta **superficies** independientes
(`ScreenA`/`ScreenB`) que el **host orquesta**, en vez de una sola app RN dueña de la navegación. RN
**no navega**: le **pide al host** que navegue. La diferencia es el mapeo de conceptos al mundo iOS:

| Concepto | Android | iOS |
|---|---|---|
| Contenedor de una surface | una `Activity` por surface | un `UIViewController` por surface |
| Back stack | back stack de Activities (`finish()`) | un único `UINavigationController` (`push`/`pop`) |
| Menú nativo | `MainActivity` (Compose) | `ContentView` (SwiftUI) |
| Montar surface | `createView(activity, moduleName)` | `ReactNativeBrownfield.shared.view(moduleName:)` |
| Runtime compartido | `ReactNativeHostManager` (1 ReactHost) | `ReactNativeBrownfield.shared` (1 factory) |

### Modelo elegido: un único `UINavigationController` + push/pop

```
┌────────────────────────────────────────────────────────────────────┐
│  Host iOS (SwiftUI + UIKit)                                          │
│                                                                      │
│  ContentView (SwiftUI menu)                                          │
│    └─ HostNavigationContainer (UIViewControllerRepresentable)        │
│         └─ UINavigationController  ◀── única pila de navegación       │
│              ├─ MenuView (UIHostingController)      "menú"            │
│              ├─ RNScreenViewController("ScreenA")   surface RN        │
│              ├─ RNScreenViewController("ScreenB")   surface RN        │
│              └─ FundsLoadingView (UIHostingController) pantalla nativa│
│                                                                      │
│  AppDelegate: ReactNativeBrownfield.shared.startReactNative {…}      │
│  HostRouter.shared: route → push/pop   (HostNavigator.handler)       │
└────────────────────────────────────────────────────────────────────┘
```

A diferencia de Android (una Activity por pantalla), en iOS **todo se empuja sobre un mismo
`UINavigationController`**, así "atrás" es el pop natural de la pila. El host es la única fuente de
verdad de la navegación.

---

## 1. El TurboModule nativo (dentro del XCFramework `brownfieldapptest`)

El mismo spec JS (`src/native/specs/NativeHostNavigation.ts`, registrado como `"HostNavigation"`) y
el mismo `codegenConfig` (`name: "BrownfieldAppSpecs"`) que usa Android generan también los símbolos
de iOS. La implementación nativa son **dos ficheros** que deben compilarse **dentro** del target
`brownfieldapptest` (el que Rock empaqueta) para que viajen en el XCFramework — el equivalente iOS de
"meter el módulo en el AAR".

### 1.1 La costura de desacople — [`HostNavigator.swift`](./ios/brownfieldapptest/HostNavigator.swift)

Gemelo iOS de `HostNavigator.kt`. El módulo vive en el framework, que **no puede** referenciar las
pantallas del host; por eso solo **reenvía** la ruta a un `handler` que el host inyecta (inversión de
dependencias → framework reutilizable).

```swift
@objc public class HostNavigator: NSObject {
  @objc public static let shared = HostNavigator()
  // Lo rellena el host. Recibe el nav controller que el módulo localizó + la ruta.
  public var handler: ((UINavigationController?, String) -> Void)?
  @objc public func dispatch(_ navigationController: UINavigationController?, route: String) {
    handler?(navigationController, route)
  }
}
```

### 1.2 El módulo — [`HostNavigationModule.mm`](./ios/brownfieldapptest/HostNavigationModule.mm)

TurboModule en **Objective-C++** que implementa el spec generado (`NativeHostNavigationSpec`). El
`.mm` (no `.m`) hace falta porque `getTurboModule:` devuelve un tipo C++ (`facebook::react::...`).

```objc
#import <BrownfieldAppSpecs/BrownfieldAppSpecs.h>   // <{codegenConfig.name}/{name}.h>

@interface HostNavigationModule : NSObject <NativeHostNavigationSpec>
@end

@implementation HostNavigationModule
RCT_EXPORT_MODULE(HostNavigation);                  // ⟵ DEBE coincidir con el nombre en JS

RCT_EXPORT_METHOD(navigate:(NSString *)route) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [HostNavigator.shared dispatch:[self topNavigationController] route:route];
  });
}
RCT_EXPORT_METHOD(goBack) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [[self topNavigationController] popViewControllerAnimated:YES];
  });
}

// New-Arch binding (misma forma que el propio módulo de brownfield).
- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params {
  return std::make_shared<facebook::react::NativeHostNavigationSpecJSI>(params);
}
@end
```

> **Diferencia clave con Android.** En Android registras un `ReactPackage` a mano en el
> `ReactNativeHostManager`. En iOS **no hay registro manual**: `RCT_EXPORT_MODULE` + `getTurboModule:`
> los **autodescubre** la maquinaria `RCTReactNativeFactory` que brownfield ya usa. El único
> requisito es que el `.mm` esté **compilado dentro del target del framework** que se empaqueta.

`goBack` hace `popViewControllerAnimated:` y `navigate` localiza el `UINavigationController` que está
presentando la surface (recorriendo desde la key window hacia el nav controller más cercano) y lo
pasa al `handler`. Así el módulo es agnóstico del host.

### 1.3 El puente al runtime — [`ReactNativeInterface.swift`](./ios/brownfieldapptest/ReactNativeInterface.swift)

Reexporta `ReactBrownfield` y expone el `Bundle` del framework (de dónde sale el JS bundle embebido):

```swift
@_exported import ReactBrownfield
public let ReactNativeBundle = Bundle(for: InternalClassForBundle.self)
class InternalClassForBundle {}
```

> `import brownfieldapptest` en el host trae, vía este reexport, `ReactNativeBrownfield`,
> `ReactNativeViewController`, `HostNavigator`, etc.

---

## 2. El host iOS
Ficheros en `BrownfieldAppiOSHost/BrownfieldAppiOSHost/` del proyecto host.

### 2.1 Arranque del runtime — `BrownfieldAppiOSHostApp.swift`

Un `App` SwiftUI con un `AppDelegate` que inicia React Native **una vez** al lanzar. El factory de
brownfield es un singleton, así que vive durante toda la app:

```swift
class AppDelegate: NSObject, UIApplicationDelegate {
  func application(_ application: UIApplication, didFinishLaunchingWithOptions …) -> Bool {
    ReactNativeBrownfield.shared.bundle = ReactNativeBundle     // bundle del framework
    ReactNativeBrownfield.shared.startReactNative {
      NSLog("React Native bundle loaded")
    }
    return true
  }
}
```

### 2.2 Menú nativo + puente a UIKit — `ContentView.swift`

El menú es SwiftUI, pero la pila es un **`UINavigationController` real** (no `NavigationStack`),
porque las surfaces RN son `UIViewController` y `popToNative`/`goBack` hacen pop de *esa* pila:

```swift
struct ContentView: View {
  var body: some View { HostNavigationContainer().ignoresSafeArea() }
}

private struct HostNavigationContainer: UIViewControllerRepresentable {
  func makeUIViewController(context: Context) -> UINavigationController {
    let menu = UIHostingController(rootView: MenuView())
    let nav = UINavigationController(rootViewController: menu)
    HostRouter.shared.register(nav)          // ⟵ entrega la pila al router
    return nav
  }
  func updateUIViewController(_ uiViewController: UINavigationController, context: Context) {}
}
```

`MenuView` son dos botones que llaman `HostRouter.shared.open("ScreenA" | "ScreenB")`.

### 2.3 El router — `HostRouter.swift`

Gemelo iOS del `HostNavigator.handler` + `when(route)` de Android. Mapea rutas a `push`, y conecta
la costura del framework (`HostNavigator.shared.handler`) para que los `navigate(...)` de RN aterricen
aquí:

```swift
final class HostRouter {
  static let shared = HostRouter()
  weak var navigationController: UINavigationController?   // la window es la dueña

  func register(_ nav: UINavigationController) {
    navigationController = nav
    HostNavigator.shared.handler = { [weak self] navFromModule, route in
      self?.open(route, on: navFromModule ?? self?.navigationController)
    }
  }

  func open(_ route: String, on nav: UINavigationController? = nil) {
    let navController = nav ?? navigationController
    switch route {
    case "ScreenA", "ScreenB":
      // El nombre de ruta es también el moduleName registrado en index.js.
      let vc = RNScreenViewController(moduleName: route)   // ⟵ contenedor propio, ver §3
      vc.title = route
      navController?.pushViewController(vc, animated: true)
    case "FundsLoading":
      let vc = UIHostingController(rootView: FundsLoadingView())
      navController?.pushViewController(vc, animated: true)
    default: break
    }
  }
}
```

> Cambiar el destino de un flujo = cambiar **una línea del `switch`**, sin tocar JS ni reempaquetar
> el framework.

### 2.4 Destino nativo — `FundsLoadingView.swift`

Mínimo, gemelo de `FundsLoadingActivity.kt`: `Text("carga de fondos")`.

### 2.5 ATS para Metro (debug) — `Info.plist`

En debug las surfaces cargan desde Metro (`localhost:8081`), así que el `Info.plist` del host incluye
la excepción ATS para `localhost` (`NSAllowsLocalNetworking` + `NSExceptionDomains > localhost`). En
release el bundle va embebido en el framework (`ReactNativeBundle`) y no hace falta.

---

## 3. ⚠️ El bug clave: la surface RN se ve ~1s y luego se queda en blanco

**El detalle más importante de la integración iOS** (el equivalente al "wrapper nullable" de Android).

### Síntoma
Al navegar a `ScreenB`, el contenido **real** de la pantalla se renderiza ~1 segundo y luego se
queda **en blanco**. El bundle carga (`Running "ScreenB"`), **no hay error de JS** (en debug saldría
un redbox) y **no es un problema de retención/ARC** (el factory es singleton y el `UINavigationController`
retiene el VC).

### Causa
El componente de la librería, `ReactNativeViewController`, monta RN **reemplazando su vista raíz**
(`self.view = reactView`) dentro de un bloque async. Ese reemplazo **no sobrevive al *layout pass***
que ocurre justo después de la animación de push, porque el `UINavigationController` está hospedado
dentro de un `UIViewControllerRepresentable` de SwiftUI con `.ignoresSafeArea()`. Tras la transición
la vista de RN se queda sin un frame válido → pantalla en blanco.

### Solución — contenedor propio del host: `RNScreenViewController.swift` (en el proyecto host)

En vez de usar `ReactNativeViewController`, el host usa un `UIViewController` propio que **mantiene su
propia `self.view`** y **añade la vista de RN como subview anclada con Auto Layout** (los 4 bordes a
la vista del VC, **no** al safe-area guide — RN ya gestiona los insets vía `SafeAreaProvider`). Así la
surface tiene siempre un frame de pantalla completa durante toda la vida del controlador.

```swift
final class RNScreenViewController: UIViewController {
  private let moduleName: String
  private var reactView: UIView?            // ref fuerte: vive con el controlador

  override func viewDidLoad() {
    super.viewDidLoad()
    guard let rnView = ReactNativeBrownfield.shared.view(
      moduleName: moduleName, initialProps: nil, launchOptions: nil) else { return }
    reactView = rnView
    rnView.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(rnView)                 // ⟵ subview, NO self.view = rnView
    NSLayoutConstraint.activate([
      rnView.topAnchor.constraint(equalTo: view.topAnchor),
      rnView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
      rnView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      rnView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
    ])
  }
}
```

Y en `HostRouter.open` se empuja `RNScreenViewController(moduleName:)` en lugar de
`ReactNativeViewController(moduleName:)`.

> **Cómo se diagnosticó** (técnica reutilizable): instrumentar el VC con `NSLog` en
> `viewDidAppear`/`viewWillDisappear`/`viewDidLayoutSubviews` imprimiendo `view.bounds`,
> `reactView.frame`, `view.window != nil` y `navigationController != nil`, y leerlo con
> `xcrun simctl spawn booted log stream --predicate 'eventMessage CONTAINS "RNScreen"'`. Con el
> contenedor propio, `rnFrame` se mantiene a pantalla completa (`{{0,0},{402,874}}`) en todo momento
> → confirmado el fix. Los logs eran solo diagnósticos y se quitaron en la versión final.

---

## 4. Flujos de navegación (mapa mental)

| Acción del usuario | Origen | Llamada | Qué pasa |
|---|---|---|---|
| Pulsa "Abrir Pantalla A/B" | Menú SwiftUI | `HostRouter.open("ScreenA"/"ScreenB")` | `push(RNScreenViewController)` con esa surface |
| "Ir a detalle" (en Home) | ScreenA (RN) | `HostNavigation.navigate('ScreenB')` | módulo → `HostNavigator.handler` → host hace push de `ScreenB` |
| "Ir a carga de fondos" | ScreenB (RN) | `HostNavigation.navigate('FundsLoading')` | host hace push de `FundsLoadingView` |
| Volver / gesto atrás | cualquiera | `HostNavigation.goBack()` o swipe | `popViewControllerAnimated:` |

En la **app cohesiva** (`bun run ios`) las mismas acciones navegan por react-navigation
(`Home → Details → Funds`), sin host. Misma UI, misma costura, distinto motor.

---

## 5. Procedimiento reproducible (de cero, para otra app)

```text
# --- React Native (multiplataforma) --- (idéntico a BROWNFIELD_NAVIGATION.md §2; ya hecho)
   costura HostNav + AppShell + spec Native<Nombre>.ts + codegenConfig + wrapper nullable + index.js

# --- Nativo (dentro del target del framework `brownfieldapptest`) ---
1) HostNavigator.swift: `object` con `handler`, desacopla framework ↔ pantallas del host.
2) <Nombre>Module.mm (Objective-C++): @interface <NativeXSpec>, RCT_EXPORT_MODULE(<NombreJS>),
   RCT_EXPORT_METHOD(navigate:/goBack), getTurboModule: → <NativeXSpecJSI>.
   Importa <{codegenConfig.name}/{name}.h>. NO se registra a mano: lo autodescubre el factory.
3) Asegúrate de que ambos ficheros compilan DENTRO del target que Rock empaqueta (van en el xcframework).
4) Reempaqueta los XCFrameworks (ver BROWNFIELD_IOS.md) y vuelve a copiarlos al host.

# --- Host iOS ---
5) AppDelegate: ReactNativeBrownfield.shared.bundle = ReactNativeBundle; startReactNative {…}.
6) ContentView (SwiftUI): menú + HostNavigationContainer (UIViewControllerRepresentable) que crea
   UN UINavigationController y llama HostRouter.shared.register(nav).
7) HostRouter: register(nav) cablea HostNavigator.shared.handler; open(route) hace el switch → push.
8) RNScreenViewController: contenedor propio que añade la vista RN como SUBVIEW anclada (NO self.view). ⟵ imprescindible
9) Una vista SwiftUI por destino nativo (FundsLoadingView) + UIHostingController al hacer push.
10) Info.plist: excepción ATS para localhost (Metro en debug).
```

**Regla de oro de portabilidad:** lo único específico de tu app son los **nombres de ruta/módulo** y
el **`switch route`** del host. Todo lo demás es mecánico.

---

## 6. Troubleshooting (fallos probables y su causa)

### 6.1 La surface RN se ve ~1s y se queda en blanco
**Causa:** `ReactNativeViewController` reemplaza `self.view` y no sobrevive al layout pass bajo el
`UIViewControllerRepresentable` de SwiftUI. **Solución:** contenedor propio que añade la vista RN como
subview anclada con Auto Layout (sección 3). Es **el** fix de esta integración.

### 6.2 `navigate('X')` no hace nada
- ¿`HostNavigation.isAvailable` es `false`? El TurboModule no viajó en el xcframework: confirma que
  `HostNavigationModule.mm` está en el target `brownfieldapptest` y **reempaqueta**.
- ¿El `route` no está en el `switch` de `HostRouter.open`? Rama no contemplada = no-op silencioso.
- ¿`topNavigationController` devuelve `nil`? Ocurre si lo llamas antes de que la surface esté en una
  ventana con nav controller.

### 6.3 `goBack` / swipe no vuelve a la pantalla esperada
Modelo de pila: cada `navigate` hace `push` (apila encima); cada `goBack`/swipe hace
`popViewControllerAnimated:`. Para que B vuelva a A, A debe seguir en la pila (no la quites al abrir B).

### 6.4 El símbolo del spec no existe al compilar el framework
(`use of undeclared identifier 'NativeHostNavigationSpec'` / `BrownfieldAppSpecs.h` no encontrado.)
El codegen no generó los símbolos iOS. Comprueba `codegenConfig` en `package.json`
(`name: "BrownfieldAppSpecs"`), que el `.mm` importe `<BrownfieldAppSpecs/BrownfieldAppSpecs.h>`, y
que se reinstalaran los pods (el codegen corre en `pod install`).

### 6.5 La surface carga pero la pantalla nativa "carga de fondos" no aparece / crashea
`FundsLoadingView` se presenta con `UIHostingController`; revisa que la rama `"FundsLoading"` del
`switch` haga el push y que el `route` que manda JS sea exactamente `"FundsLoading"`.

### 6.6 Crash al arrancar por `Dynatrace.framework` faltante (u otra dependencia nativa)
No es de navegación, pero aparece al integrar: si el JS usa una librería con binario nativo propio
(p. ej. Dynatrace), su `.xcframework` debe copiarse, enlazarse y **embeberse** en el host (ver
`wire_frameworks.rb` y `BROWNFIELD_IOS.md`).

### 6.7 Pantalla en blanco desde Metro (no la del bug §6.1)
Si el bundle no carga (no ves `Running "ScreenB"`), revisa que Metro esté arriba
(`curl localhost:8081/status` → 200) y la excepción ATS de localhost en el `Info.plist` del host.

---

## 7. Ideas para extender
- **Pasar parámetros**: amplía el spec a `navigate(route, params)` (o un JSON string) y pásalos como
  `initialProps` a `ReactNativeBrownfield.shared.view(moduleName:initialProps:)`.
- **Resultados RN ↔ nativo**: `ReactNativeBrownfield.postMessage` / `onMessage` para devolver datos.
- **Paridad Android**: este patrón es el espejo de `BROWNFIELD_NAVIGATION.md`; mantén los nombres de
  ruta/módulo sincronizados entre ambas plataformas.
```
