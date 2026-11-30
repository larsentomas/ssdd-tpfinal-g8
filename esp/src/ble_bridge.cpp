/**
 * @file ble_bridge.cpp
 * @brief Implementación del periférico GATT BLE v1 (ESP32) y traza hexadecimal para Wokwi.
 */
#include "ble_bridge.h"

#include <stdio.h>
#include <string.h>

#ifdef ARDUINO
#include <Arduino.h>
#endif

#ifndef DISABLE_BLE_HW
#define DISABLE_BLE_HW 0
#endif

#if defined(ARDUINO) && defined(ESP32) && !DISABLE_BLE_HW
#include <BLE2902.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <freertos/FreeRTOS.h>
#include <freertos/portmacro.h>
#endif

namespace ob {

namespace {
#ifdef ARDUINO
void print_hex_line(const char* tag, const uint8_t* data, size_t len) {
  Serial.print(tag);
  for (size_t i = 0U; i < len; ++i) {
    if (i > 0U) Serial.print(' ');
    if (data[i] < 0x10U) Serial.print('0');
    Serial.print(data[i], HEX);
  }
  Serial.println();
}
#endif

#if defined(ARDUINO) && defined(ESP32) && !DISABLE_BLE_HW
portMUX_TYPE g_ble_mux = portMUX_INITIALIZER_UNLOCKED;

BLECharacteristic* g_char_product = nullptr;
BLECharacteristic* g_char_uid = nullptr;
BLECharacteristic* g_char_proto = nullptr;
BLECharacteristic* g_char_fw = nullptr;
BLECharacteristic* g_char_location = nullptr;
BLECharacteristic* g_char_status = nullptr;
BLECharacteristic* g_char_command = nullptr;
BLECharacteristic* g_char_ack = nullptr;

class UnitServerCallbacks : public BLEServerCallbacks {
 public:
  explicit UnitServerCallbacks(BleBridge* bridge) : bridge_(bridge) {}
  void onConnect(BLEServer* /*server*/) override { bridge_->onCentralConnected(); }
  void onDisconnect(BLEServer* /*server*/) override { bridge_->onCentralDisconnected(); }

 private:
  BleBridge* bridge_;
};

class CommandWriteCallbacks : public BLECharacteristicCallbacks {
 public:
  explicit CommandWriteCallbacks(BleBridge* bridge) : bridge_(bridge) {}
  void onWrite(BLECharacteristic* characteristic) override {
    const auto val = characteristic->getValue();
    bridge_->onRawCommandWrite(
        reinterpret_cast<const uint8_t*>(val.c_str()),
        val.length());
  }

 private:
  BleBridge* bridge_;
};

class CccdSubscribeCallbacks : public BLEDescriptorCallbacks {
 public:
  explicit CccdSubscribeCallbacks(BleBridge* bridge) : bridge_(bridge) {}
  void onWrite(BLEDescriptor* descriptor) override {
    const uint8_t* val = descriptor->getValue();
    const size_t len = descriptor->getLength();
    if (val && len >= 2U && (val[0] & 0x01U) != 0U) {
      bridge_->onSubscriptionsRequested();
    }
  }

 private:
  BleBridge* bridge_;
};

void add_notify_descriptor(BLECharacteristic* ch, CccdSubscribeCallbacks* cb) {
  BLE2902* desc = new BLE2902();
  desc->setNotifications(false);
  desc->setCallbacks(cb);
  ch->addDescriptor(desc);
}
#endif
}  // namespace

void BleBridge::onCentralConnected() {
  connected_ = true;
  pending_initial_sync_ = true;
}

void BleBridge::onCentralDisconnected() {
  connected_ = false;
  need_restart_adv_ = true;
}

void BleBridge::onSubscriptionsRequested() {
  pending_initial_sync_ = true;
}

void BleBridge::onRawCommandWrite(const uint8_t* data, size_t len) {
  ob_command_t cmd;
  if (!decode_command_le(data, len, cmd)) {
    return;
  }
#ifndef DISABLE_BLE_HW
#define DISABLE_BLE_HW 0
#endif

#if defined(ARDUINO) && defined(ESP32) && !DISABLE_BLE_HW
  portENTER_CRITICAL(&g_ble_mux);
#endif
  if (cmd_count_ < kIncomingCmdQueueCap) {
    const size_t tail = (cmd_head_ + cmd_count_) % kIncomingCmdQueueCap;
    cmd_ring_[tail] = cmd;
    ++cmd_count_;
  }
#ifndef DISABLE_BLE_HW
#define DISABLE_BLE_HW 0
#endif

#if defined(ARDUINO) && defined(ESP32) && !DISABLE_BLE_HW
  portEXIT_CRITICAL(&g_ble_mux);
#endif
}

bool BleBridge::pushSimulatedCommand(const uint8_t* raw_5_bytes, size_t len) {
  ob_command_t cmd;
  if (!decode_command_le(raw_5_bytes, len, cmd)) {
    return false;
  }
  onRawCommandWrite(raw_5_bytes, len);
  return true;
}

bool BleBridge::begin(const uint8_t uid[6], const char* initial_fw) {
  if (uid) {
    memcpy(uid_, uid, 6U);
  }
  format_ble_adv_name(uid_, adv_name_);
  snprintf(fw_version_, sizeof(fw_version_), "%s", (initial_fw && initial_fw[0]) ? initial_fw : "1.0.0");

  ob_location_t init_loc = {};
  init_loc.hdop_x100 = 0xFFFFU;
  encode_location_le(init_loc, last_loc_bytes_);

  ob_status_t init_st = {};
  init_st.battery_pct = 255U;
  init_st.link_rssi_dbm = -127;
  init_st.link_snr_db = 0;
  init_st.flags = 0U;
  init_st.seq = 0U;
  init_st.age_s = 65535U;
  encode_status_le(init_st, last_status_bytes_);

#ifndef DISABLE_BLE_HW
#define DISABLE_BLE_HW 0
#endif

#if defined(ARDUINO) && defined(ESP32) && !DISABLE_BLE_HW
  const uint8_t uuid_svc[16] = {OB_UUID_SERVICE};
  const uint8_t uuid_prod[16] = {OB_UUID_PRODUCT};
  const uint8_t uuid_uid[16] = {OB_UUID_UID};
  const uint8_t uuid_proto[16] = {OB_UUID_PROTO};
  const uint8_t uuid_fw[16] = {OB_UUID_FW};
  const uint8_t uuid_loc[16] = {OB_UUID_LOCATION};
  const uint8_t uuid_st[16] = {OB_UUID_STATUS};
  const uint8_t uuid_cmd[16] = {OB_UUID_COMMAND};
  const uint8_t uuid_ack[16] = {OB_UUID_ACK};

  char str_svc[37], str_prod[37], str_uid[37], str_proto[37], str_fw[37];
  char str_loc[37], str_st[37], str_cmd[37], str_ack[37];
  format_uuid_str(uuid_svc, str_svc);
  format_uuid_str(uuid_prod, str_prod);
  format_uuid_str(uuid_uid, str_uid);
  format_uuid_str(uuid_proto, str_proto);
  format_uuid_str(uuid_fw, str_fw);
  format_uuid_str(uuid_loc, str_loc);
  format_uuid_str(uuid_st, str_st);
  format_uuid_str(uuid_cmd, str_cmd);
  format_uuid_str(uuid_ack, str_ack);

  BLEDevice::init(adv_name_);
  BLEServer* server = BLEDevice::createServer();
  server->setCallbacks(new UnitServerCallbacks(this));

  // 30 handles cubre las 8 características + 3 descriptores CCCD 2902 sin truncamientos.
  BLEService* service = server->createService(BLEUUID(str_svc), 30U);

  g_char_product = service->createCharacteristic(BLEUUID(str_prod), BLECharacteristic::PROPERTY_READ);
  g_char_product->setValue(
      reinterpret_cast<uint8_t*>(const_cast<char*>(OB_PRODUCT_ID)),
      strlen(OB_PRODUCT_ID));

  g_char_uid = service->createCharacteristic(BLEUUID(str_uid), BLECharacteristic::PROPERTY_READ);
  g_char_uid->setValue(uid_, 6U);

  uint8_t proto_ver = OB_PROTO_VERSION;
  g_char_proto = service->createCharacteristic(BLEUUID(str_proto), BLECharacteristic::PROPERTY_READ);
  g_char_proto->setValue(&proto_ver, 1U);

  g_char_fw = service->createCharacteristic(BLEUUID(str_fw), BLECharacteristic::PROPERTY_READ);
  g_char_fw->setValue(reinterpret_cast<uint8_t*>(fw_version_), strlen(fw_version_));

  auto* sub_cb = new CccdSubscribeCallbacks(this);

  g_char_location = service->createCharacteristic(
      BLEUUID(str_loc),
      BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  g_char_location->setValue(last_loc_bytes_, BLE_LOCATION_BYTES);
  add_notify_descriptor(g_char_location, sub_cb);

  g_char_status = service->createCharacteristic(
      BLEUUID(str_st),
      BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  g_char_status->setValue(last_status_bytes_, BLE_STATUS_BYTES);
  add_notify_descriptor(g_char_status, sub_cb);

  g_char_command = service->createCharacteristic(
      BLEUUID(str_cmd),
      BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  g_char_command->setCallbacks(new CommandWriteCallbacks(this));

  g_char_ack = service->createCharacteristic(
      BLEUUID(str_ack),
      BLECharacteristic::PROPERTY_NOTIFY);
  add_notify_descriptor(g_char_ack, sub_cb);

  service->start();

  BLEAdvertising* advertising = BLEDevice::getAdvertising();
  advertising->addServiceUUID(BLEUUID(str_svc));
  advertising->setScanResponse(true);
  // Intervalo de publicidad entre 100 ms (0x00A0 * 0.625ms) y 250 ms (0x0190 * 0.625ms).
  advertising->setMinInterval(0x00A0);
  advertising->setMaxInterval(0x0190);
  BLEDevice::startAdvertising();
#endif

  return true;
}

void BleBridge::setFwVersion(const char* fw_version) {
  if (!fw_version || fw_version[0] == '\0') {
    return;
  }
  snprintf(fw_version_, sizeof(fw_version_), "%s", fw_version);
#ifndef DISABLE_BLE_HW
#define DISABLE_BLE_HW 0
#endif

#if defined(ARDUINO) && defined(ESP32) && !DISABLE_BLE_HW
  if (g_char_fw) {
    g_char_fw->setValue(reinterpret_cast<uint8_t*>(fw_version_), strlen(fw_version_));
  }
#endif
}

void BleBridge::updateLocation(const ob_location_t& loc, bool notify_now) {
  encode_location_le(loc, last_loc_bytes_);
#ifndef DISABLE_BLE_HW
#define DISABLE_BLE_HW 0
#endif

#if defined(ARDUINO) && defined(ESP32) && !DISABLE_BLE_HW
  if (g_char_location) {
    g_char_location->setValue(last_loc_bytes_, BLE_LOCATION_BYTES);
    if (notify_now && connected_) {
      g_char_location->notify();
    }
  }
#else
  (void)notify_now;
#endif
#ifdef ARDUINO
  if (notify_now) {
    print_hex_line("[BLE NOTIFY LOCATION] ", last_loc_bytes_, BLE_LOCATION_BYTES);
  }
#endif
}

void BleBridge::updateStatus(const ob_status_t& status, bool notify_now) {
  encode_status_le(status, last_status_bytes_);
#ifndef DISABLE_BLE_HW
#define DISABLE_BLE_HW 0
#endif

#if defined(ARDUINO) && defined(ESP32) && !DISABLE_BLE_HW
  if (g_char_status) {
    g_char_status->setValue(last_status_bytes_, BLE_STATUS_BYTES);
    if (notify_now && connected_) {
      g_char_status->notify();
    }
  }
#else
  (void)notify_now;
#endif
#ifdef ARDUINO
  if (notify_now) {
    print_hex_line("[BLE NOTIFY STATUS]   ", last_status_bytes_, BLE_STATUS_BYTES);
  }
#endif
}

void BleBridge::notifyAck(const ob_ack_t& ack) {
  uint8_t bytes[BLE_ACK_BYTES];
  encode_ack_le(ack, bytes);
#ifndef DISABLE_BLE_HW
#define DISABLE_BLE_HW 0
#endif

#if defined(ARDUINO) && defined(ESP32) && !DISABLE_BLE_HW
  if (g_char_ack) {
    g_char_ack->setValue(bytes, BLE_ACK_BYTES);
    if (connected_) {
      g_char_ack->notify();
    }
  }
#endif
#ifdef ARDUINO
  print_hex_line("[BLE NOTIFY CMD_ACK]  ", bytes, BLE_ACK_BYTES);
#endif
}

bool BleBridge::pollCommand(ob_command_t& out_cmd) {
#ifndef DISABLE_BLE_HW
#define DISABLE_BLE_HW 0
#endif

#if defined(ARDUINO) && defined(ESP32) && !DISABLE_BLE_HW
  if (need_restart_adv_) {
    need_restart_adv_ = false;
    BLEDevice::startAdvertising();
  }
  if (pending_initial_sync_ && connected_) {
    pending_initial_sync_ = false;
    if (g_char_location) {
      g_char_location->setValue(last_loc_bytes_, BLE_LOCATION_BYTES);
      g_char_location->notify();
    }
    if (g_char_status) {
      g_char_status->setValue(last_status_bytes_, BLE_STATUS_BYTES);
      g_char_status->notify();
    }
  }
#endif

  bool has_cmd = false;
#ifndef DISABLE_BLE_HW
#define DISABLE_BLE_HW 0
#endif

#if defined(ARDUINO) && defined(ESP32) && !DISABLE_BLE_HW
  portENTER_CRITICAL(&g_ble_mux);
#endif
  if (cmd_count_ > 0U) {
    out_cmd = cmd_ring_[cmd_head_];
    cmd_head_ = (cmd_head_ + 1U) % kIncomingCmdQueueCap;
    --cmd_count_;
    has_cmd = true;
  }
#ifndef DISABLE_BLE_HW
#define DISABLE_BLE_HW 0
#endif

#if defined(ARDUINO) && defined(ESP32) && !DISABLE_BLE_HW
  portEXIT_CRITICAL(&g_ble_mux);
#endif
  return has_cmd;
}

}  // namespace ob
