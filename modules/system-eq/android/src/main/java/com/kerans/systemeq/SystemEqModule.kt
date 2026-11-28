package com.kerans.systemeq

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SystemEqModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("SystemEq")

    Function("isEnabled") { SystemEqEngine.isActive }

    // Band gains in decibels for each ear. Band n covers the range up to cutoffsHz[n].
    Function("apply") { cutoffsHz: List<Double>, leftDb: List<Double>, rightDb: List<Double> ->
      val curve = Curve(cutoffsHz.toFloats(), leftDb.toFloats(), rightDb.toFloats())
      SystemEqEngine.apply(curve)
      SystemEqEngine.save(context, curve)
      ContextCompat.startForegroundService(context, Intent(context, SystemEqService::class.java))
    }

    Function("disable") {
      SystemEqEngine.save(context, null)
      context.stopService(Intent(context, SystemEqService::class.java))
      SystemEqEngine.release()
    }
  }

  private fun List<Double>.toFloats() = FloatArray(size) { this[it].toFloat() }
}
