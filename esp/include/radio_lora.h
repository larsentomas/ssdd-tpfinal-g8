/**
 * @file radio_lora.h
 * @brief Implementación de IRadio sobre módulo SX1278 Ra-01 (433.175 MHz).
 */
#pragma once

#include "radio_interface.h"

#ifdef ARDUINO

namespace ob {

struct LoRaPins {
  int sck;
  int miso;
  int mosi;
  int ss;
  int rst;
  int dio0;
};

class RadioLoRa : public IRadio {
 public:
  explicit RadioLoRa(const LoRaPins& pins);

  bool begin() override;
  bool sendFrame(const uint8_t* frame, size_t len) override;
  bool pollFrame(
      uint8_t* out_frame,
      size_t max_len,
      size_t& out_len,
      RxPacketMeta& out_meta) override;
  const char* transportName() const override { return "RadioLoRa(SX1278)"; }

 private:
  LoRaPins pins_;
  bool initialized_ = false;
};

}  // namespace ob

#endif
