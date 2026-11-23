/**
 * @file radio_sim.cpp
 * @brief Implementación de RadioSimByteStream y RadioSim.
 */
#include "radio_sim.h"

#include <string.h>

#ifdef ARDUINO
#include <Arduino.h>
#endif

#include "protocol_v1.h"

namespace ob {

void RadioSimByteStream::reset() {
  len_ = 0;
  last_byte_ms_ = 0;
  resync_drops_ = 0;
}

void RadioSimByteStream::shiftLeft(size_t count) {
  if (count == 0U) {
    return;
  }
  if (count >= len_) {
    len_ = 0U;
    return;
  }
  memmove(buf_, buf_ + count, len_ - count);
  len_ -= count;
}

void RadioSimByteStream::pushByte(uint8_t b, uint32_t now_ms) {
  if (len_ > 0U && static_cast<uint32_t>(now_ms - last_byte_ms_) >= kStallTimeoutMs) {
    // Una trama anterior quedó truncada; descartamos el prefijo para no bloquear la nueva.
    shiftLeft(1U);
    ++resync_drops_;
  }
  if (len_ >= kBufferCapacity) {
    shiftLeft(1U);
    ++resync_drops_;
  }
  buf_[len_++] = b;
  last_byte_ms_ = now_ms;
}

void RadioSimByteStream::checkTimeout(uint32_t now_ms) {
  if (len_ > 0U && static_cast<uint32_t>(now_ms - last_byte_ms_) >= kStallTimeoutMs) {
    shiftLeft(1U);
    ++resync_drops_;
    last_byte_ms_ = now_ms;
  }
}

bool RadioSimByteStream::extractFrame(uint8_t* out_frame, size_t max_len, size_t& out_len) {
  out_len = 0U;
  while (len_ > 0U) {
    size_t sync_pos = 0U;
    while (sync_pos < len_ && buf_[sync_pos] != PROTO_SYNC_0) {
      ++sync_pos;
    }
    if (sync_pos > 0U) {
      resync_drops_ += static_cast<uint32_t>(sync_pos);
      shiftLeft(sync_pos);
    }
    if (len_ < 2U) {
      return false;
    }
    if (buf_[1] != PROTO_SYNC_1) {
      shiftLeft(1U);
      ++resync_drops_;
      continue;
    }
    if (len_ < 5U) {
      return false;
    }

    const uint8_t ver = buf_[2];
    const uint8_t frame_len = buf_[4];
    if (ver != PROTO_VER || frame_len < PROTO_MIN_FRAME_LEN || frame_len > PROTO_MAX_FRAME_LEN) {
      shiftLeft(1U);
      ++resync_drops_;
      continue;
    }
    if (len_ < frame_len) {
      return false;
    }

    const uint16_t expected_crc = read_u16_be(&buf_[frame_len - 2U]);
    const uint16_t computed_crc = crc16_ccitt_false(&buf_[2], frame_len - 4U);
    if (expected_crc != computed_crc) {
      // Descarta solo el primer byte (0xAA) para no perder un AA 55 válido en el payload.
      shiftLeft(1U);
      ++resync_drops_;
      continue;
    }

    if (!out_frame || max_len < frame_len) {
      shiftLeft(frame_len);
      return false;
    }
    memcpy(out_frame, buf_, frame_len);
    out_len = frame_len;
    shiftLeft(frame_len);
    return true;
  }
  return false;
}

#ifdef ARDUINO

RadioSim::RadioSim(Stream& stream, int16_t default_rssi, int8_t default_snr)
    : stream_(stream), default_rssi_(default_rssi), default_snr_(default_snr) {}

bool RadioSim::begin() {
  parser_.reset();
  return true;
}

bool RadioSim::sendFrame(const uint8_t* frame, size_t len) {
  if (!frame || len < PROTO_MIN_FRAME_LEN || len > PROTO_MAX_FRAME_LEN) {
    return false;
  }
  const size_t written = stream_.write(frame, len);
  stream_.flush();
  return written == len;
}

void RadioSim::feedBytes(const uint8_t* data, size_t len, uint32_t now_ms) {
  if (!data) {
    return;
  }
  for (size_t i = 0U; i < len; ++i) {
    parser_.pushByte(data[i], now_ms);
  }
}

bool RadioSim::extractBufferedFrame(
    uint8_t* out_frame,
    size_t max_len,
    size_t& out_len,
    RxPacketMeta& out_meta) {
  parser_.checkTimeout(millis());
  if (!parser_.extractFrame(out_frame, max_len, out_len)) {
    return false;
  }
  out_meta.rssi_dbm = default_rssi_;
  out_meta.snr_db = default_snr_;
  out_meta.has_rf_metrics = false;
  return true;
}

bool RadioSim::pollFrame(
    uint8_t* out_frame,
    size_t max_len,
    size_t& out_len,
    RxPacketMeta& out_meta) {
  const uint32_t now_ms = millis();
  while (stream_.available() > 0) {
    const int c = stream_.read();
    if (c < 0) {
      break;
    }
    parser_.pushByte(static_cast<uint8_t>(c), now_ms);
    if (parser_.extractFrame(out_frame, max_len, out_len)) {
      out_meta.rssi_dbm = default_rssi_;
      out_meta.snr_db = default_snr_;
      out_meta.has_rf_metrics = false;
      return true;
    }
  }
  return extractBufferedFrame(out_frame, max_len, out_len, out_meta);
}
#endif

}  // namespace ob
