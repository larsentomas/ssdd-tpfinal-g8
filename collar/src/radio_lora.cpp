/**
 * @file radio_lora.cpp
 * @brief Implementación SX1278 Ra-01 con parámetros obligatorios de Interfaz 1 en Arduino Nano.
 */
#include "radio_lora.h"

#ifdef ARDUINO

#include <Arduino.h>
#include <LoRa.h>
#include <SPI.h>

#include "collar_config.h"
#include "protocol_v1.h"

namespace ob {

namespace {
int16_t clamp_rssi(int rssi) {
  if (rssi < -128) return -128;
  if (rssi > 0) return 0;
  return static_cast<int16_t>(rssi);
}

int8_t clamp_snr(float snr) {
  const long rounded = static_cast<long>(snr >= 0.0f ? (snr + 0.5f) : (snr - 0.5f));
  if (rounded < -30L) return -30;
  if (rounded > 30L) return 30;
  return static_cast<int8_t>(rounded);
}
}  // namespace

RadioLoRa::RadioLoRa(const LoRaPins& pins) : pins_(pins) {}

bool RadioLoRa::begin() {
  SPI.begin();
  LoRa.setPins(pins_.ss, pins_.rst, pins_.dio0);
  if (!LoRa.begin(LORA_FREQUENCY_HZ)) {
    initialized_ = false;
    return false;
  }

  LoRa.setSignalBandwidth(LORA_BANDWIDTH_HZ);
  LoRa.setSpreadingFactor(LORA_SPREADING_FACTOR);
  LoRa.setCodingRate4(LORA_CODING_RATE_DENOM);
  LoRa.setSyncWord(LORA_SYNC_WORD);
  LoRa.setTxPower(LORA_TX_POWER_DBM);
  LoRa.setPreambleLength(LORA_PREAMBLE_LEN);
  LoRa.enableCrc();
  LoRa.receive();

  initialized_ = true;
  return true;
}

bool RadioLoRa::sendFrame(const uint8_t* frame, size_t len) {
  if (!initialized_ || !frame || len < PROTO_MIN_FRAME_LEN || len > PROTO_MAX_FRAME_LEN) {
    return false;
  }
  if (!LoRa.beginPacket()) {
    return false;
  }
  LoRa.write(frame, len);
  const bool ok = (LoRa.endPacket() == 1);
  LoRa.receive();
  return ok;
}

bool RadioLoRa::pollFrame(
    uint8_t* out_frame,
    size_t max_len,
    size_t& out_len,
    RxPacketMeta& out_meta) {
  out_len = 0U;
  if (!initialized_) {
    return false;
  }

  const int packet_size = LoRa.parsePacket();
  if (packet_size <= 0) {
    return false;
  }

  size_t count = 0U;
  while (LoRa.available() > 0) {
    const int b = LoRa.read();
    if (b < 0) {
      break;
    }
    if (out_frame && count < max_len) {
      out_frame[count] = static_cast<uint8_t>(b);
    }
    ++count;
  }

  if (!out_frame || count > max_len || count < PROTO_MIN_FRAME_LEN || count > PROTO_MAX_FRAME_LEN) {
    return false;
  }

  out_len = count;
  out_meta.rssi_dbm = clamp_rssi(LoRa.packetRssi());
  out_meta.snr_db = clamp_snr(LoRa.packetSnr());
  out_meta.has_rf_metrics = true;
  return true;
}

}  // namespace ob

#endif
