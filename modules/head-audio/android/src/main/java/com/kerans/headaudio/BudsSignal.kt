package com.kerans.headaudio

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.os.Build

/**
 * Reads how strongly the phone receives the connected earbuds, to find out whether that says
 * anything useful about how far away the phone is. Android has no single supported way to read
 * it for earbuds that are playing music, so two are tried side by side:
 * the "link", a low-energy connection to the earbuds that is asked for its strength, and the
 * "scan", listening for the short announcements the earbuds broadcast.
 *
 * The permission is asked for in JavaScript before [start]; a refusal ends in state "denied".
 */
@SuppressLint("MissingPermission")
object BudsSignal {
  /** "idle", "searching", "none", "connecting", "connected", "failed", "denied" or "unsupported". */
  @Volatile private var state = "idle"
  @Volatile private var name: String? = null
  @Volatile private var linkDbm = 0
  @Volatile private var linkCount = 0
  @Volatile private var scanDbm = 0
  @Volatile private var scanCount = 0
  @Volatile private var scanning = false
  @Volatile private var target: BluetoothDevice? = null
  @Volatile private var gatt: BluetoothGatt? = null
  private var triedClassic = false
  private var appContext: Context? = null

  fun start(context: Context) {
    stop()
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      state = "unsupported"
      return
    }
    appContext = context
    val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
    if (adapter == null || !adapter.isEnabled) {
      state = "none"
      return
    }
    state = "searching"
    try {
      // The earbuds are whichever device is connected for music, over either kind of Bluetooth.
      val profiles = mutableListOf(BluetoothProfile.A2DP)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) profiles += BluetoothProfile.LE_AUDIO
      var waiting = profiles.size
      for (profile in profiles) {
        val asked = adapter.getProfileProxy(context, object : BluetoothProfile.ServiceListener {
          override fun onServiceConnected(which: Int, proxy: BluetoothProfile) {
            val found = try { proxy.connectedDevices.firstOrNull() } catch (denied: SecurityException) { null }
            adapter.closeProfileProxy(which, proxy)
            synchronized(this@BudsSignal) {
              waiting--
              if (state != "searching") return
              if (found != null) begin(context, found) else if (waiting == 0) state = "none"
            }
          }
          override fun onServiceDisconnected(which: Int) = Unit
        }, profile)
        if (!asked) synchronized(this) { if (--waiting == 0 && state == "searching") state = "none" }
      }
    } catch (denied: SecurityException) {
      state = "denied"
    }
  }

  private fun begin(context: Context, device: BluetoothDevice) {
    try {
      target = device
      name = device.name
      state = "connecting"
      triedClassic = false
      gatt = device.connectGatt(context, false, link, BluetoothDevice.TRANSPORT_LE)
      val scanner = context.getSystemService(BluetoothManager::class.java).adapter.bluetoothLeScanner
      val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
      scanner?.startScan(null, settings, scan)
      scanning = scanner != null
    } catch (denied: SecurityException) {
      state = "denied"
    }
  }

  private val link = object : BluetoothGattCallback() {
    override fun onConnectionStateChange(connection: BluetoothGatt, status: Int, newState: Int) {
      if (connection !== gatt) return
      if (status == BluetoothGatt.GATT_SUCCESS && newState == BluetoothProfile.STATE_CONNECTED) {
        state = "connected"
        return
      }
      if (newState != BluetoothProfile.STATE_DISCONNECTED) return
      connection.close()
      val device = target
      val context = appContext
      // Some earbuds only accept this over the same kind of Bluetooth the music uses.
      if (!triedClassic && device != null && context != null) {
        triedClassic = true
        state = "connecting"
        gatt = try {
          device.connectGatt(context, false, this, BluetoothDevice.TRANSPORT_BREDR)
        } catch (denied: SecurityException) { null }
        if (gatt != null) return
      }
      gatt = null
      state = "failed"
    }

    override fun onReadRemoteRssi(connection: BluetoothGatt, rssi: Int, status: Int) {
      if (status != BluetoothGatt.GATT_SUCCESS) return
      linkDbm = rssi
      linkCount++
    }
  }

  private val scan = object : ScanCallback() {
    override fun onScanResult(callbackType: Int, result: ScanResult) {
      val device = target ?: return
      val known = name
      val sameName = known != null && (result.scanRecord?.deviceName == known || result.device.name == known)
      if (result.device.address != device.address && !sameName) return
      scanDbm = result.rssi
      scanCount++
    }
  }

  /**
   * The latest readings in dBm, with a count for each that grows with every new reading.
   * Also asks the link for its next reading, so call this at the rate readings are wanted.
   */
  fun read(): Map<String, Any?> {
    if (state == "connected") {
      try { gatt?.readRemoteRssi() } catch (denied: SecurityException) { state = "denied" }
    }
    return mapOf(
      "state" to state, "name" to name, "scanning" to scanning,
      "linkDbm" to linkDbm, "linkCount" to linkCount, "scanDbm" to scanDbm, "scanCount" to scanCount,
    )
  }

  fun stop() {
    val context = appContext
    try {
      if (scanning && context != null) {
        context.getSystemService(BluetoothManager::class.java)?.adapter?.bluetoothLeScanner?.stopScan(scan)
      }
      // Only this app's own connection is closed. The music connection is not touched.
      gatt?.disconnect()
      gatt?.close()
    } catch (denied: SecurityException) {
      // Nothing was open if the permission is gone.
    }
    gatt = null
    target = null
    name = null
    scanning = false
    linkCount = 0
    scanCount = 0
    state = "idle"
  }
}
