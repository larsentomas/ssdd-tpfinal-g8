/**
 * @file gps_nmea.h
 * @brief Fuente GPS NMEA procesada con TinyGPS++ (ruta pregrabada en PROGMEM o NEO-6M real).
 */
#pragma once

#include <stddef.h>
#include <stdint.h>

#include "collar_state.h"

#ifdef ARDUINO
#include <Stream.h>
#include <TinyGPS++.h>
#endif

namespace ob {

class GpsNmeaSource {
 public:
  static constexpr size_t kRouteWaypointCount = 6;

  void begin();

  /**
   * @brief Avanza al siguiente punto de la ruta NMEA pregrabada en PROGMEM y alimenta TinyGPS++.
   */
  void advanceSimulatedWaypoint();

#ifdef ARDUINO
  /**
   * @brief Lee bytes NMEA disponibles desde un módulo GPS real (u-blox NEO-6M) hacia TinyGPS++.
   */
  void pollHardwareStream(Stream& stream);
#endif

  /**
   * @brief Fuerza un estado de fix para pruebas en simulación (-1=normal, 0=none, 1=2D, 2=3D).
   */
  void setSimulatedFixOverride(int8_t fix_mode) { fix_override_ = fix_mode; }
  int8_t simulatedFixOverride() const { return fix_override_; }

  GpsSnapshot snapshot();
  size_t currentWaypointIndex() const { return waypoint_idx_; }
  uint32_t sentencesProcessed() const { return sentences_ok_; }

 private:
  void feedNmeaChar(char c);

#ifdef ARDUINO
  TinyGPSPlus gps_;
#else
  int32_t fallback_lat_e6_ = 0;
  int32_t fallback_lon_e6_ = 0;
  uint8_t fallback_fix_ = LORA_FIX_NONE;
  uint8_t fallback_sats_ = 0;
  uint16_t fallback_hdop_x100_ = 0xFFFFU;
  char line_buf_[96] = {};
  size_t line_len_ = 0;
#endif

  size_t waypoint_idx_ = 0;
  int8_t fix_override_ = -1;
  uint32_t sentences_ok_ = 0;
};

}  // namespace ob
