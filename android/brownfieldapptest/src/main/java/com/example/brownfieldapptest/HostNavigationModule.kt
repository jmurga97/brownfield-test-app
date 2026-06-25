package com.example.brownfieldapptest

import com.example.brownfieldapptest.specs.NativeHostNavigationSpec
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactMethod

/**
 * TurboModule that lets React Native ask the native host to navigate.
 *
 * The TypeScript spec lives at `src/native/specs/NativeHostNavigation.ts`;
 * React Native codegen generates the abstract [NativeHostNavigationSpec]
 * (package `com.example.brownfieldapptest.specs`, from `codegenConfig`), which
 * this class implements. It is wired up in [HostNavigationPackage] and
 * registered in [ReactNativeHostManager].
 */
class HostNavigationModule(reactContext: ReactApplicationContext) :
    NativeHostNavigationSpec(reactContext) {

    override fun getName(): String = NAME

    /** Forward a route to the host-registered handler (see [HostNavigator]). */
    @ReactMethod
    override fun navigate(route: String) {
        val activity = currentActivity ?: return
        activity.runOnUiThread { HostNavigator.dispatch(activity, route) }
    }

    /**
     * Pop the current RN surface: finishing the hosting Activity returns to
     * whatever launched it (the native menu, or the previous native screen).
     */
    @ReactMethod
    override fun goBack() {
        currentActivity?.let { activity -> activity.runOnUiThread { activity.finish() } }
    }

    companion object {
        const val NAME = "HostNavigation"
    }
}
