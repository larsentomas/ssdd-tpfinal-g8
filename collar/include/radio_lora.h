/**
 * @file radio_lora.h
 * @brief Driver IRadio sobre módulo SX1278 Ra-01 (433.175 MHz) para Arduino Nano v3.
 */
#pragma once

#include "radio_interface.h"

#ifdef ARDUINO

namespace ob {

struct LoRaPins {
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
  const char* transportName() const override { return "RadioLoRa"; }

 private:
  LoRaPins pins_;
  bool initialized_ = false;
};

}  // namespace ob

#endif
