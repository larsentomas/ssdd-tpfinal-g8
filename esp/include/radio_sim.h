/**
 * @file radio_sim.h
 * @brief Transporte RadioSim por puerto serie (115200 8N1) con re-sincronización binaria.
 */
#pragma once

#include <stddef.h>
#include <stdint.h>

#include "radio_interface.h"

#ifdef ARDUINO
#include <Stream.h>
#endif

namespace ob {

/**
 * @brief Máquina de re-sincronización byte a byte en C++ puro (testeable sin Arduino).
 *
 * Implementa el algoritmo de la especificación:
 * - Busca SYNC = AA 55.
 * - Valida VER == 0x01 y 12 <= LEN <= 64.
 * - Verifica CRC-16/CCITT-FALSE al completar LEN bytes.
 * - Ante error de largo o CRC, descarta únicamente el primer byte (0xAA) y re-escanea.
 */
class RadioSimByteStream {
 public:
  static constexpr size_t kBufferCapacity = 128;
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

  /**
   * @brief Permite inyectar bytes leídos externamente (por ejemplo desde un multiplexor Serial)
   *        sin consumir bytes de comandos de diagnóstico texto.
   */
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
