# Brownfield iOS con Rock — Guía de empaquetado y errores resueltos

Cómo convertir una app **React Native CLI (bare, sin Expo)** en **XCFrameworks** para
integrarla en una app iOS nativa existente, usando [Rock](https://www.rockjs.dev/)
(`package:ios`). Documenta **cada error** que apareció y su **solución concreta**, para
reproducirlo en otros entornos y otras apps.

> Resultado esperado: `bun run package:ios` termina con `Success 🎉` y genera 4
> xcframeworks (`<framework>.xcframework`, `ReactBrownfield.xcframework`,
> `hermesvm.xcframework`, `ReactNativeDependencies.xcframework`), cada uno con slices
> `ios-arm64` (device) + `ios-arm64_x86_64-simulator`.

---

## 0. Contexto y versiones

Estos fixes son específicos de combinaciones **bleeding-edge**. Si tus versiones difieren,
puede que algún workaround sobre o falte. Entorno verificado:

| Componente | Versión |
|---|---|
| React Native | 0.84.1 (New Architecture, Hermes) |
| React | 19.2.3 |
| macOS / Xcode | arm64 / Xcode 26.5 (iPhoneSimulator26.5) |
| Ruby (Homebrew) | 4.0.5 |
| CocoaPods (Homebrew) | 1.16.2 — pero el **bundler** del proyecto usa 1.15.2 |
| Node | 24 (vía nvm) |
| Gestor de paquetes | bun |
| Rock CLI | 0.13.4 (vía `bunx`, casa con `@rock-js/*` 0.13.x) |
| Plugins | `@rock-js/plugin-brownfield-ios` + `-android` 0.13.4 |

Librerías nativas presentes (relevantes a los errores): `@react-native-firebase/app`+`remote-config`,
`react-native-reanimated`+`react-native-worklets`, `react-native-svg`, `@callstack/react-native-brownfield`.

**Nombres usados en esta guía** (sustitúyelos por los tuyos):
- App target / scheme principal: `BrownfieldApp`
- **Framework target** (el que se empaqueta): `brownfieldapptest`

---

## 1. Resumen del flujo (pasos 2–6 de la guía de Rock)

1. **Adoptar Rock** sin instalación global, vía `bunx` (este proyecto venía del RN Community CLI).
2. **Podfile**: target anidado del framework (`inherit! :complete`).
3. **Build Phase** "Bundle React Native code and images" en el framework target.
4. **Archivo Swift** que reexporta `ReactBrownfield`.
5. **`rock.config.mjs`** con el plugin brownfield.
6. **`rock package:ios`** → genera los XCFrameworks.

El "trabajo real" no fueron los pasos, sino los **8 errores** de la sección 3.

---

## 2. Configuración aplicada (lo que quedó)

### 2.1 `package.json` — scripts Rock (vía bunx, sin instalar global)
```jsonc
"scripts": {
  "rock": "bunx rock@0.13.4",
  // RCT_USE_PREBUILT_RNCORE=0 es CLAVE — ver error #4
  "package:ios": "RCT_USE_PREBUILT_RNCORE=0 bunx rock@0.13.4 package:ios --scheme brownfieldapptest --configuration Release"
}
```
> Pinea la versión de `rock` a la de tus plugins `@rock-js/*` para evitar desajustes.
> No tocamos los scripts `react-native run-*`: `bun run ios/android` siguen funcionando.

### 2.2 `rock.config.mjs` (raíz)
```js
import { pluginBrownfieldIos } from '@rock-js/plugin-brownfield-ios';
import { pluginBrownfieldAndroid } from '@rock-js/plugin-brownfield-android';
export default { plugins: [pluginBrownfieldIos(), pluginBrownfieldAndroid()] };
```

### 2.3 Framework target — Build Settings (paso 1 de la guía)
En el target `brownfieldapptest` (no en la app):

| Build Setting | Clave interna | Valor |
|---|---|---|
| Build Libraries for Distribution | `BUILD_LIBRARY_FOR_DISTRIBUTION` | **YES** |
| User Script Sandboxing | `ENABLE_USER_SCRIPT_SANDBOXING` | **NO** |
| Skip Install | `SKIP_INSTALL` | **NO** |
| Enable Module Verifier | `ENABLE_MODULE_VERIFIER` | **NO** |
| Supported Platforms | `SUPPORTED_PLATFORMS` | **`iphoneos iphonesimulator`** |

> El target de framework nace de la plantilla de Xcode con `SUPPORTED_PLATFORMS = "iphoneos
> iphonesimulator macosx xros xrsimulator"`. Recórtalo a iOS: solo empaquetas slices iOS y
> los slices macOS/Catalyst rompen el `xcframework` en el host (mismo motivo por el que el
> host se limita a iPhone). Déjalo igual que el target de la app.

### 2.4 `ios/brownfieldapptest/ReactNativeInterface.swift` (paso 4 de la guía)
```swift
@_exported import ReactBrownfield
public let ReactNativeBundle = Bundle(for: InternalClassForBundle.self)
class InternalClassForBundle {}
```

### 2.5 `ios/Podfile` (cambios clave; ver errores #3, #4, #5, #7)
```ruby
$RNFirebaseAsStaticFramework = true

# Rock brownfield necesita pods como frameworks (error #7)
use_frameworks! :linkage => :static

target 'BrownfieldApp' do
  config = use_native_modules!
  # (con use_frameworks! NO van :modular_headers de Firebase — ver error #7)
  use_react_native!(:path => config[:reactNativePath], :app_path => "#{Pod::Config.instance.installation_root}/..")

  target 'brownfieldapptest' do   # paso 2 de la guía
    inherit! :complete
  end

  post_install do |installer|
    react_native_post_install(installer, config[:reactNativePath], :mac_catalyst_enabled => false)
    installer.pods_project.targets.each do |t|
      t.build_configurations.each do |c|
        # error #3 (Firebase non-modular). El per-target WARN se ignora con
        # explicit modules (Xcode 26), así que solo hace falta ALLOW + cflags.
        c.build_settings['CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES'] = 'YES'
        cflags = c.build_settings['OTHER_CFLAGS'] || ['$(inherited)']
        cflags = [cflags] unless cflags.is_a?(Array)
        c.build_settings['OTHER_CFLAGS'] = (cflags + [
          '-Wno-non-modular-include-in-framework-module',
          '-Wno-error=non-modular-include-in-framework-module',
        ]).uniq
        # los pods se construyen sin library evolution
        c.build_settings['BUILD_LIBRARY_FOR_DISTRIBUTION'] = 'NO'
        c.build_settings['SWIFT_ENABLE_LIBRARY_EVOLUTION'] = 'NO'
      end
    end
  end
end
```

### 2.6 `Gemfile` (error #2)
```ruby
# Ruby 3.4/4.0 sacaron estas de la stdlib
gem 'nkf'    # provee 'kconv' (lo requiere CFPropertyList)
gem 'tsort'  # lo requiere molinillo
```

---

## 3. Errores y soluciones (en orden de aparición)

> **Tip transversal**: para ver el error real de `xcodebuild`/Rock, filtra por `error:`
> (con dos puntos). Las líneas `error ...` sin dos puntos son ecos de comandos clang (ruido).
> Y `tee` enmascara el exit code: usa `set -o pipefail`.

### Error #0 — El proyecto no es un proyecto Rock
**Síntoma:** la guía asume un proyecto Rock; `rock package:ios` no existe (`react-native run-*` en scripts, sin `rock` en deps).
**Causa:** proyecto creado con el RN Community CLI, no con Rock.
**Solución:** adoptar Rock **sin instalación global**, con `bunx rock@<versión>` en scripts de `package.json` (ver 2.1) + `rock.config.mjs` (2.2). Pinea la versión a la de tus plugins.
**Por qué:** `package:ios`/`package:aar` los registra el plugin brownfield; Rock es un reemplazo del CLI comunitario y convive con `react-native run-*`.

### Error #1 — No se puede teclear en Xcode (entorno controlado)
**Síntoma:** imposible editar Build Settings por GUI (sin teclado en Xcode).
**Causa:** restricción del entorno (IDE en modo solo-click).
**Solución:** editar `ios/<App>.xcodeproj/project.pbxproj` **programáticamente** con el gem `xcodeproj` que trae CocoaPods:
```bash
export GEM_HOME="$(brew --prefix)/Cellar/cocoapods/1.16.2_2/libexec"  # ajusta la versión
/usr/bin/ruby -e "require 'xcodeproj'; p Xcodeproj::VERSION"
```
Luego un script Ruby que busca el target y setea `c.build_settings[...]`, `project.save`. **Cierra Xcode antes** (para que no pise el archivo). Valida con `plutil -lint project.pbxproj`.
**Por qué:** es exactamente lo que hace la GUI, pero sin riesgo de click equivocado y automatizable. *(Si puedes usar la GUI, este error no aplica.)*

### Error #2 — `LoadError: cannot load such file -- kconv` (Ruby 4)
**Síntoma:** el `pod install` que ejecuta Rock peta:
```
LoadError - cannot load such file -- kconv
  CFPropertyList-3.0.8/.../rbCFPropertyList.rb
  cocoapods-1.15.2/lib/cocoapods/xcode/xcframework.rb
```
**Causa:** Ruby ≥3.4/4.0 sacó `kconv` (gem `nkf`) y `tsort` de la stdlib; el `vendor/bundle` del proyecto (CocoaPods 1.15.2 + CFPropertyList 3.0.8) los requiere. (El `pod` de Homebrew funciona porque trae su propio set de gemas compatible; Rock usa el **bundler** del proyecto.)
**Solución:** añadir al `Gemfile` `gem 'nkf'` y `gem 'tsort'`, luego `bundle install`.
**Por qué:** restaura los módulos que el CocoaPods viejo espera en la stdlib.
**Reproducible si:** usas Ruby ≥3.4 con un Gemfile que fija CocoaPods <1.16.

### Error #3 — `include of non-modular header inside framework module` (Firebase)
**Síntoma (fatal en Release):**
```
RNFBApp/RCTConvert+FIRApp.h: error: include of non-modular header inside framework
module 'RNFBApp...': '.../React-Core/React/RCTConvert.h'
[-Werror,-Wnon-modular-include-in-framework-module]
```
**Causa:** `@react-native-firebase` (framework) incluye headers no-modulares de React-Core. Con **explicit modules de Xcode 26**, el ajuste por-target `CLANG_WARN_NON_MODULAR_INCLUDE_IN_FRAMEWORK_MODULE=NO` se **ignora** al precompilar el módulo (PCM).
**Solución (post_install, para todos los pods):**
```ruby
c.build_settings['CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES'] = 'YES'
c.build_settings['OTHER_CFLAGS'] = (cflags + [
  '-Wno-non-modular-include-in-framework-module',
  '-Wno-error=non-modular-include-in-framework-module']).uniq
```
**Por qué:** `CLANG_ALLOW_...` (ojo: **ALLOW**, plural) + el flag en `OTHER_CFLAGS` sí sobreviven al PCM de explicit modules y degradan el error a warning.
**Reproducible si:** usas `@react-native-firebase` en RN 0.83+ con frameworks/Xcode 26.

### Error #4 — `'React/CoreModulesPlugins.h' file not found` (React Core prebuilt)
**Síntoma:**
```
React.framework/Headers/React_Core/React_Core-umbrella.h: error:
'React/CoreModulesPlugins.h' file not found
<unknown>:0: error: could not build Objective-C module 'React'
```
**Causa:** RN 0.84 distribuye **React Core precompilado** por defecto; su umbrella header está roto al integrarse como framework (issue conocido [invertase/react-native-firebase#8883](https://github.com/invertase/react-native-firebase/issues/8883)).
**Solución:** compilar React Native **desde fuente** con la env var:
```bash
RCT_USE_PREBUILT_RNCORE=0 <comando>   # ya está en el script package:ios
```
**Trampa importante:** la env var solo aplica **al regenerar los pods**. Si Rock se salta el `pod install` (pods ya presentes), no surte efecto. Fuérzalo:
```bash
rm -rf ios/Pods ios/Podfile.lock
RCT_USE_PREBUILT_RNCORE=0 bundle exec pod install   # debe decir "[ReactNativeCore] Building from source: true"
# y luego construye con --no-install-pods para que Rock use esos pods
```
**Por qué:** los binarios precompilados no exponen todos los headers que necesita un consumidor tipo framework; desde fuente sí.
**Reproducible si:** RN ≥0.84 + empaquetado en frameworks.
**Coste:** el build desde fuente (Release, device+sim) es **muy pesado en disco** (~10–15 GB libres) y lento (~20–40 min en frío).

### Error #5 — `failed to verify module interface of '<framework>'`
**Síntoma:**
```
<framework>.swiftinterface:6:19: error: cannot load underlying module for 'ReactBrownfield'
<framework>.swiftinterface:1:1: error: failed to verify module interface
```
**Causa:** con `BUILD_LIBRARY_FOR_DISTRIBUTION=YES` (library evolution), Swift **verifica** la interfaz textual reimportando `ReactBrownfield`, que se compiló sin library evolution → no puede cargar su módulo.
**Solución:** mantener library evolution (hace falta para el `.swiftinterface`, ver error #6) pero **saltarse la verificación** pasando el flag del driver directamente (el build setting `SWIFT_VERIFY_EMITTED_MODULE_INTERFACE=NO` lo ignora Xcode 26):
```ruby
# en el target del framework
c.build_settings['OTHER_SWIFT_FLAGS'] = ['$(inherited)', '-no-verify-emitted-module-interface']
```
**Por qué:** la emisión del `.swiftinterface` solo escribe la línea de import; la verificación (que es lo que falla) es un chequeo opcional.

### Error #6 — `create-xcframework`: `No 'swiftinterface' files found`
**Síntoma:**
```
No 'swiftinterface' files found within '.../<framework>.framework/Modules/<framework>.swiftmodule'
```
**Causa:** `xcodebuild -create-xcframework` **exige** un `.swiftinterface` para empaquetar un framework Swift; el `.swiftinterface` solo se emite **con** library evolution. (Si lo desactivaste para esquivar el error #5, reaparece aquí.)
**Solución:** `BUILD_LIBRARY_FOR_DISTRIBUTION=YES` **+** `SWIFT_ENABLE_LIBRARY_EVOLUTION=YES` en el target del framework, **junto con** el `-no-verify-emitted-module-interface` del error #5. Los dos a la vez: emites la interfaz pero no la verificas.
**Por qué:** errores #5 y #6 tiran en direcciones opuestas; el equilibrio es *library evolution ON + verificación OFF*.

### Error #7 — `create-xcframework`: `path does not point to a valid framework: .../ReactBrownfield/ReactBrownfield.framework`
**Síntoma:** el **primer** merge (`<framework>.xcframework`) funciona, pero el **segundo** (ReactBrownfield) falla porque no existe `ReactBrownfield.framework` (hay `libReactBrownfield.a`).
**Causa:** Rock empaqueta **varios** xcframeworks (app + ReactBrownfield + Hermes + ReactNativeDependencies). Espera que los pods sean **frameworks**; en un proyecto heredado del Community CLI se compilan como **librerías estáticas**.
**Solución:** activar frameworks en el Podfile y **quitar** los `:modular_headers` de Firebase (CocoaPods los rechaza con use_frameworks y ya no hacen falta):
```ruby
linkage = (ENV['USE_FRAMEWORKS'] || 'static').to_sym
use_frameworks! :linkage => linkage
# borrar:  pod 'GoogleUtilities', :modular_headers => true  (y FirebaseCoreInternal, FirebaseABTesting)
```
Después: `rm -rf ios/Pods ios/Podfile.lock .rock/cache` y `pod install` de nuevo (desde fuente, ver #4).
**Por qué:** con `use_frameworks! :linkage => :static` cada pod produce un `.framework` (estático por dentro) que `create-xcframework` sí acepta.
**OJO:** cambia **todo** tu build iOS (incluido `bun run ios`). Verifica que la app normal siga compilando.

### Error #8 — `No space left on device` / `file too small to contain ... magic`
**Síntoma:** el build muere a media compilación; o luego aparecen PCMs corruptos
(`is not a valid module file: file too small to contain precompiled file magic`).
**Causa:** el build desde fuente (#4) llena el disco; al llenarse, deja módulos truncados en la caché.
**Solución:**
1. Liberar disco (necesitas ~10–15 GB libres para device+sim; ~5–8 GB para un solo slice con `--destination simulator`).
2. Borrar caché corrupta: `rm -rf .rock/cache/ios/derivedData/ModuleCache.noindex` y `.../Build/Intermediates.noindex/ExplicitPrecompiledModules`.
3. Espacio seguro recuperable: `~/Library/Developer/Xcode/DerivedData/*` (Rock usa su propia `.rock/cache`, no esta).
**Por qué:** Release + dos destinos + RN desde fuente = decenas de GB de intermedios.
**Reproducible si:** disco casi lleno.

### Error #9 — `Cycle inside BrownfieldApp; building could produce unreliable results` (`bun run ios`)
**Síntoma:** el empaquetado (`package:ios`) funciona, pero la **app normal** (`bun run ios` /
build del scheme `BrownfieldApp`) peta con:
```
error: Cycle inside BrownfieldApp; building could produce unreliable results.
Cycle details:
→ Target 'BrownfieldApp' has copy command from '.../brownfieldapptest.framework'
  to '.../BrownfieldApp.app/Frameworks/brownfieldapptest.framework'
○ That command depends on command in Target 'BrownfieldApp': script phase "[CP-User] [RNFB] Core Configuration"
○ Target 'BrownfieldApp' has process command with output '.../BrownfieldApp.app/Info.plist'
```
> **Trampa de diagnóstico:** el log viene lleno de líneas que empiezan por `error` **sin dos
> puntos** (ecos de comandos clang de RNReanimated compilando desde fuente) → **ruido**, no el
> fallo. El error real es el único `error:` **con** dos puntos: el *Cycle*. Filtra con
> `grep -nE "error:|Cycle inside"` (ver tip de la sección 3).

**Causa:** al crear el **framework target** `brownfieldapptest` (sección 2.3), quedó enganchado
en el target de la **app** en dos build phases: **Link Binary With Libraries** y **Embed
Frameworks**. Así, al construir la app, Xcode intenta copiar/firmar `brownfieldapptest.framework`
dentro de `BrownfieldApp.app/Frameworks/`, y esa copia depende del script `[RNFB] Core Configuration`
→ del `ProcessInfoPlistFile` → que vuelve a depender de la copia del framework. Ciclo irresoluble.
**La app standalone NO necesita ese framework**: es solo el artefacto de empaquetado para Rock;
la app cohesiva navega con react-navigation y el wrapper `HostNavigation` devuelve `null` sin el
módulo nativo (ver `BROWNFIELD_NAVIGATION.md` §2.4).
**Solución:** quitar `brownfieldapptest.framework` del target **`BrownfieldApp`** — de **Link
Binary** y de **Embed Frameworks** — y la dependencia de target app→`brownfieldapptest`. **No
tocar** el target `brownfieldapptest` (sigue generando el xcframework). Programáticamente con el
gem `xcodeproj` (cerrar Xcode antes, validar con `plutil -lint`):
```ruby
app = project.targets.find { |t| t.name == "BrownfieldApp" }
app.build_phases.each do |ph|
  next unless ph.is_a?(Xcodeproj::Project::Object::PBXFrameworksBuildPhase) ||
              ph.is_a?(Xcodeproj::Project::Object::PBXCopyFilesBuildPhase)
  ph.files.dup.each { |bf| ph.remove_build_file(bf) if bf.file_ref&.display_name == "brownfieldapptest.framework" }
end
app.dependencies.dup.each { |d| d.remove_from_project if d.target&.name == "brownfieldapptest" }
project.save
```
**Verifica:** `xcodebuild -workspace ios/BrownfieldApp.xcworkspace -scheme BrownfieldApp -configuration Debug -destination 'platform=iOS Simulator,name=iPhone 17' build` → `BUILD SUCCEEDED`.
**Por qué:** el framework target es para **empaquetar**, no para que la app lo embeba. Embeberlo
en la propia app crea la copia circular con las script phases de Firebase/Info.plist.
**Reproducible si:** creaste el framework target dentro del **mismo** `.xcodeproj` que la app y
Xcode lo añadió a las fases de la app (lo hace al arrastrar/crear el target). Es la otra cara del
aviso del error #7 ("verifica que la app normal siga compilando").

---

## 4. Procedimiento reproducible (de cero, resumido)

```bash
# 0) Scripts Rock en package.json + rock.config.mjs (secciones 2.1, 2.2)
# 0) Crear framework target en Xcode + build settings (sección 2.3) + ReactNativeInterface.swift (2.4)
#    Tras crearlo, QUITA brownfieldapptest.framework de Link Binary + Embed Frameworks del
#    target de la app y la dependencia app→brownfieldapptest (error #9), o `bun run ios` petará.

# 1) Gemfile: añadir nkf y tsort (error #2)
bundle install

# 2) Podfile: use_frameworks! :static, target anidado, post_install (sección 2.5)

# 3) Pods desde fuente, como frameworks (errores #4 y #7)
rm -rf ios/Pods ios/Podfile.lock .rock/cache
cd ios && RCT_USE_PREBUILT_RNCORE=0 bundle exec pod install && cd ..
#   verifica:  "[ReactNativeCore] Building from source: true"  y  ReactBrownfield instalado

# 4) Empaquetar (errores #5/#6 ya en los build settings del framework target)
RCT_USE_PREBUILT_RNCORE=0 bunx rock@0.13.4 package:ios \
  --scheme brownfieldapptest --configuration Release --no-install-pods
#   --destination simulator  → solo un slice (menos disco), pero el merge final
#   espera AMBOS slices; para el .xcframework universal NO pases --destination.
```

Salida esperada en `.rock/cache/ios/package/`:
```
brownfieldapptest.xcframework        (ios-arm64 + ios-arm64_x86_64-simulator)
ReactBrownfield.xcframework
hermesvm.xcframework
ReactNativeDependencies.xcframework
```

## 5. Verificación

```bash
cd .rock/cache/ios/package
du -sh *.xcframework
ls brownfieldapptest.xcframework        # debe haber ios-arm64 e ios-arm64_x86_64-simulator
```

---

## 6. Notas de portabilidad

- Los errores **#2, #4, #5, #6** son de **toolchain** (Ruby 4, Xcode 26, RN 0.84): si bajas
  de versión puede que no aparezcan.
- Los errores **#3 (Firebase)** y **#7 (use_frameworks)** dependen de **tus dependencias**:
  sin Firebase, #3 no aplica; si tu proyecto ya nace en Rock, #7 viene resuelto.
- **#0 y #1** son del **setup** (proyecto no-Rock, edición sin GUI): si tu proyecto ya es
  Rock o editas Xcode a mano, sáltalos.
- Mantén **alineadas** las versiones de `rock` y `@rock-js/*`.
- **No borres `.rock/cache`** salvo que cambies Podfile/linkage: guarda el build incremental.
