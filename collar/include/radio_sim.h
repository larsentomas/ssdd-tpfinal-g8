/**
 * @file radio_sim.h
 * @brief Transporte RadioSim por puerto serie (115200 8N1) para Arduino Nano / PC.
 */
#pragma once

#include <stddef.h>
#include <stdint.h>

#include "radio_interface.h"

#ifdef ARDUINO
#include <Stream.h>
#endif

namespace ob {

class RadioSimByteStream {
 public:
#ifdef __AVR__
  static constexpr size_t kBufferCapacity = 80;
#else
  static constexpr size_t kBufferCapacity = 128;
#endif
  static constexpr uint32_t kStallTimeoutMs = 250;

  void reset();
  void pushByte(uint8_t b, uint32_t now_ms);
  void checkTimeout(uint32_t now_ms);
  bool extractFrame(uint8_t* out_frame, size_t max_len, size_t& out_len);

  size_t bufferedBytes() const { return len_; }
  uint32_t resyncDropCount() const { return resync_drops_; }

 private:
  void shiftLeft(size_t count);

  uint8_t buf_[kBufferCapacity] = {};
  size_t len_ = 0;
  uint32_t last_byte_ms_ = 0;
  uint32_t resync_drops_ = 0;
};

#ifdef ARDUINO
class RadioSim : public IRadio {
 public:
  explicit RadioSim(Stream& stream, int16_t default_rssi = -65, int8_t default_snr = 10);

  bool begin() override;
  bool sendFrame(const uint8_t* frame, size_t len) override;
  bool pollFrame(
      uint8_t* out_frame,
      size_t max_len,
      size_t& out_len,
      RxPacketMeta& out_meta) override;
  const char* transportName() const override { return "RadioSim"; }

  void feedBytes(const uint8_t* data, size_t len, uint32_t now_ms);
  bool extractBufferedFrame(
      uint8_t* out_frame,
      size_t max_len,
      size_t& out_len,
      RxPacketMeta& out_meta);

 private:
  Stream& stream_;
  RadioSimByteStream parser_;
  int16_t default_rssi_;
  int8_t default_snr_;
};
#endif

}  // namespace ob
