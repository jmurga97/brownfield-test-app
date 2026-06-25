package com.example.brownfieldapptest

import android.app.Application
import com.callstack.reactnativebrownfield.OnJSBundleLoaded
import com.callstack.reactnativebrownfield.ReactNativeBrownfield
import com.facebook.react.PackageList

/**
 * Wraps the react-native-brownfield API so the host (native) Android app only
 * needs to pass an [Application] instance and never touches React Native APIs
 * directly.
 */
object ReactNativeHostManager {
    fun initialize(application: Application, onJSBundleLoaded: OnJSBundleLoaded? = null) {
        // ReactNativeBrownfield.initialize already calls SoLoader.init() and
        // DefaultNewArchitectureEntryPoint.load() internally, so we must NOT also
        // call ReactNativeApplicationEntryPoint.loadReactNative() here — doing both
        // overrides the New Architecture feature flags twice and crashes at startup
        // ("Feature flags cannot be overridden more than once").
        //
        // PackageList autolinks the node_modules native modules, but our own
        // custom HostNavigationModule is NOT in node_modules, so we add it manually.
        val packages = PackageList(application).packages.toMutableList()
        packages.add(HostNavigationPackage())
        ReactNativeBrownfield.initialize(application, packages, onJSBundleLoaded)
    }
}
