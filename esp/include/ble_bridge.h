/**
 * @file ble_bridge.h
 * @brief Servidor periférico BLE GATT v1 (ob.lora.unit) y puente de diagnóstico serie.
 */
#pragma once

#include <stddef.h>
#include <stdint.h>

#include "ble_codec.h"
#include "ble_profile.h"

namespace ob {

class BleBridge {
 public:
  static constexpr size_t kIncomingCmdQueueCap = 8;

  bool begin(const uint8_t uid[6], const char* initial_fw);

  void setFwVersion(const char* fw_version);
  void updateLocation(const ob_location_t& loc, bool notify_now);
  void updateStatus(const ob_status_t& status, bool notify_now);
  void notifyAck(const ob_ack_t& ack);

  /**
   * @brief Procesa tareas pendientes de BLE (notificación inicial tras suscripción, re-advertising)
   *        y extrae un comando entrante escrito por el teléfono si hay disponible.
   */
  bool pollCommand(ob_command_t& out_cmd);

  /**
   * @brief Permite inyectar un comando BLE simulado (ej. desde consola serie en Wokwi).
   */
  bool pushSimulatedCommand(const uint8_t* raw_5_bytes, size_t len);

  bool isConnected() const { return connected_; }
  const char* advertisingName() const { return adv_name_; }
  const uint8_t* unitUid() const { return uid_; }

  // Hooks internos usados por callbacks BLE en ESP32.
  void onCentralConnected();
  void onCentralDisconnected();
  void onSubscriptionsRequested();
  void onRawCommandWrite(const uint8_t* data, size_t len);

 private:
  uint8_t uid_[6] = {};
  char adv_name_[8] = {};
  char fw_version_[17] = {};
  uint8_t last_loc_bytes_[BLE_LOCATION_BYTES] = {};
  uint8_t last_status_bytes_[BLE_STATUS_BYTES] = {};

  volatile bool connected_ = false;
  volatile bool need_restart_adv_ = false;
  volatile bool pending_initial_sync_ = false;

  ob_command_t cmd_ring_[kIncomingCmdQueueCap] = {};
  size_t cmd_head_ = 0;
  size_t cmd_count_ = 0;
};

}  // namespace ob
