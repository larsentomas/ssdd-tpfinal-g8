/**
 * @file radio_interface.h
 * @brief Abstracción de capa física de radio (IRadio) para independizar el protocolo del hardware.
 */
#pragma once

#include <stddef.h>
#include <stdint.h>

namespace ob {

struct RxPacketMeta {
  int16_t rssi_dbm = -65;
  int8_t snr_db = 10;
  bool has_rf_metrics = false;
};

class IRadio {
 public:
  virtual ~IRadio() = default;

  virtual bool begin() = 0;
  virtual bool sendFrame(const uint8_t* frame, size_t len) = 0;
  virtual bool pollFrame(
      uint8_t* out_frame,
      size_t max_len,
      size_t& out_len,
      RxPacketMeta& out_meta) = 0;
  virtual const char* transportName() const = 0;
};

}  // namespace ob
