package com.example.brownfieldapptest

import android.app.Activity

/**
 * Decoupling seam between the RN navigation TurboModule (compiled into this AAR)
 * and the host app's concrete screens.
 *
 * The AAR cannot reference the host app's Activities, so instead of navigating
 * directly, [HostNavigationModule] forwards a route name here and the host
 * (which depends on this AAR) registers a [handler] mapping routes to its own
 * navigation. Register it once, e.g. in the host Application.onCreate:
 *
 * ```kotlin
 * HostNavigator.handler = { activity, route ->
 *     when (route) {
 *         "FundsLoading" -> activity.startActivity(Intent(activity, FundsLoadingActivity::class.java))
 *     }
 * }
 * ```
 */
object HostNavigator {
    /** Invoked on the UI thread with the current Activity and the requested route. */
    var handler: ((activity: Activity, route: String) -> Unit)? = null

    fun dispatch(activity: Activity, route: String) {
        handler?.invoke(activity, route)
    }
}
