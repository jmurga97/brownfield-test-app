package com.example.brownfieldapptest

import android.view.View
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ReactShadowNode
import com.facebook.react.uimanager.ViewManager
import java.util.Collections

/**
 * Registers [HostNavigationModule].
 *
 * This mirrors how `@callstack/react-native-brownfield` registers its own
 * TurboModule: a plain [ReactPackage] returning the module from
 * `createNativeModules`. In React Native 0.84 (bridgeless / New Architecture)
 * the TurboModule manager discovers TurboModules from this path, so no
 * `BaseReactPackage` / `ReactModuleInfoProvider` boilerplate is required.
 */
class HostNavigationPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): MutableList<NativeModule> {
        val modules = ArrayList<NativeModule>()
        modules.add(HostNavigationModule(reactContext))
        return modules
    }

    override fun createViewManagers(
        reactContext: ReactApplicationContext
    ): MutableList<ViewManager<View, ReactShadowNode<*>>> = Collections.emptyList()
}
