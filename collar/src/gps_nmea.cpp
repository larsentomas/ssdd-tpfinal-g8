/**
 * @file gps_nmea.cpp
 * @brief Implementación de ruta NMEA en PROGMEM procesada con la librería TinyGPS++.
 */
#include "gps_nmea.h"

#include <stdlib.h>
#include <string.h>

#ifdef ARDUINO
#include <Arduino.h>
#ifdef __AVR__
#include <avr/pgmspace.h>
#else
#include <pgmspace.h>
#endif
#else
#define PROGMEM
#define pgm_read_byte(addr) (*(const uint8_t*)(addr))
#define pgm_read_ptr(addr) (*(const void* const*)(addr))
#endif

namespace ob {

namespace {

// Ruta circular de 6 puntos (~Buenos Aires / Obelisco) con checksum NMEA verificado.
const char kWp0Gga[] PROGMEM = "$GPGGA,120000.00,3436.2233,S,05822.8955,W,1,08,1.20,25.0,M,0.0,M,,*52\r\n";
const char kWp0Rmc[] PROGMEM = "$GPRMC,120000.00,A,3436.2233,S,05822.8955,W,1.20,090.0,221126,,,A*62\r\n";

const char kWp1Gga[] PROGMEM = "$GPGGA,120015.00,3436.2310,S,05822.8810,W,1,08,1.15,25.0,M,0.0,M,,*50\r\n";
const char kWp1Rmc[] PROGMEM = "$GPRMC,120015.00,A,3436.2310,S,05822.8810,W,1.40,115.0,221126,,,A*6C\r\n";

const char kWp2Gga[] PROGMEM = "$GPGGA,120030.00,3436.2450,S,05822.8640,W,1,07,1.30,25.0,M,0.0,M,,*57\r\n";
const char kWp2Rmc[] PROGMEM = "$GPRMC,120030.00,A,3436.2450,S,05822.8640,W,1.60,135.0,221126,,,A*63\r\n";

const char kWp3Gga[] PROGMEM = "$GPGGA,120045.00,3436.2520,S,05822.8900,W,1,08,1.10,25.0,M,0.0,M,,*55\r\n";
const char kWp3Rmc[] PROGMEM = "$GPRMC,120045.00,A,3436.2520,S,05822.8900,W,1.10,245.0,221126,,,A*6F\r\n";

const char kWp4Gga[] PROGMEM = "$GPGGA,120100.00,3436.2380,S,05822.9120,W,1,09,0.95,25.0,M,0.0,M,,*5F\r\n";
const char kWp4Rmc[] PROGMEM = "$GPRMC,120100.00,A,3436.2380,S,05822.9120,W,1.30,310.0,221126,,,A*6B\r\n";

const char kWp5Gga[] PROGMEM = "$GPGGA,120115.00,3436.2280,S,05822.9050,W,1,08,1.05,25.0,M,0.0,M,,*55\r\n";
const char kWp5Rmc[] PROGMEM = "$GPRMC,120115.00,A,3436.2280,S,05822.9050,W,1.25,025.0,221126,,,A*69\r\n";

const char* const kRouteGga[GpsNmeaSource::kRouteWaypointCount] PROGMEM = {
    kWp0Gga, kWp1Gga, kWp2Gga, kWp3Gga, kWp4Gga, kWp5Gga};
const char* const kRouteRmc[GpsNmeaSource::kRouteWaypointCount] PROGMEM = {
    kWp0Rmc, kWp1Rmc, kWp2Rmc, kWp3Rmc, kWp4Rmc, kWp5Rmc};

#ifndef ARDUINO
int32_t parse_nmea_coord_e6(const char* field, char hemi) {
  if (!field || field[0] == '\0') return 0;
  const double raw = strtod(field, nullptr);
  const int deg = static_cast<int>(raw / 100.0);
  const double minutes = raw - static_cast<double>(deg * 100);
  const double decimal = static_cast<double>(deg) + (minutes / 60.0);
  long e6 = static_cast<long>(decimal * 1000000.0 + 0.5);
  if (hemi == 'S' || hemi == 'W') e6 = -e6;
  return static_cast<int32_t>(e6);
}
#endif

}  // namespace

void GpsNmeaSource::begin() {
  waypoint_idx_ = 0U;
  fix_override_ = -1;
  sentences_ok_ = 0U;
}

void GpsNmeaSource::feedNmeaChar(char c) {
#ifdef ARDUINO
  if (gps_.encode(c)) {
    ++sentences_ok_;
  }
#else
  if (c == '\r') {
    return;
  }
  if (c == '\n') {
    line_buf_[line_len_] = '\0';
    if (line_len_ > 10U && strncmp(line_buf_, "$GPGGA,", 7) == 0) {
      const char* star = strchr(line_buf_, '*');
      if (star && star[1] && star[2]) {
        uint8_t xor_sum = 0U;
        for (const char* p = line_buf_ + 1; p < star; ++p) {
          xor_sum ^= static_cast<uint8_t>(*p);
        }
        const uint8_t expected = static_cast<uint8_t>(strtoul(star + 1, nullptr, 16));
        if (xor_sum == expected) {
          char copy[96];
          strncpy(copy, line_buf_, sizeof(copy) - 1U);
          copy[sizeof(copy) - 1U] = '\0';
          char* fields[15] = {};
          size_t idx = 0U;
          char* p = copy;
          while (idx < 15U) {
            fields[idx++] = p;
            char* comma = strchr(p, ',');
            if (!comma) break;
            *comma = '\0';
            p = comma + 1;
          }
          if (idx >= 9U && fields[6] && atoi(fields[6]) > 0) {
            fallback_lat_e6_ = parse_nmea_coord_e6(fields[2], fields[3] ? fields[3][0] : 'N');
            fallback_lon_e6_ = parse_nmea_coord_e6(fields[4], fields[5] ? fields[5][0] : 'E');
            fallback_sats_ = static_cast<uint8_t>(atoi(fields[7]));
            const double hdop = fields[8] ? strtod(fields[8], nullptr) : 99.99;
            fallback_hdop_x100_ = static_cast<uint16_t>(hdop * 100.0 + 0.5);
            fallback_fix_ = (fallback_sats_ >= 4U) ? LORA_FIX_3D : LORA_FIX_2D;
            ++sentences_ok_;
          }
        }
      }
    }
    line_len_ = 0U;
    return;
  }
  if (line_len_ + 1U < sizeof(line_buf_)) {
    line_buf_[line_len_++] = c;
  } else {
    line_len_ = 0U;
  }
#endif
}

void GpsNmeaSource::advanceSimulatedWaypoint() {
  const char* gga_ptr =
      reinterpret_cast<const char*>(pgm_read_ptr(&kRouteGga[waypoint_idx_]));
  const char* rmc_ptr =
      reinterpret_cast<const char*>(pgm_read_ptr(&kRouteRmc[waypoint_idx_]));

  for (size_t i = 0U;; ++i) {
    const char c = static_cast<char>(pgm_read_byte(gga_ptr + i));
    if (c == '\0') break;
    feedNmeaChar(c);
  }
  for (size_t i = 0U;; ++i) {
    const char c = static_cast<char>(pgm_read_byte(rmc_ptr + i));
    if (c == '\0') break;
    feedNmeaChar(c);
  }

  waypoint_idx_ = (waypoint_idx_ + 1U) % kRouteWaypointCount;
}

#ifdef ARDUINO
void GpsNmeaSource::pollHardwareStream(Stream& stream) {
  while (stream.available() > 0) {
    const int c = stream.read();
    if (c >= 0) {
      feedNmeaChar(static_cast<char>(c));
    }
  }
}

static int32_t raw_degrees_to_e6(const RawDegrees& raw) {
  const int32_t mag =
      static_cast<int32_t>(raw.deg) * 1000000L +
      static_cast<int32_t>(raw.billionths / 1000UL);
  return raw.negative ? -mag : mag;
}
#endif

GpsSnapshot GpsNmeaSource::snapshot() {
  GpsSnapshot snap;
#ifdef ARDUINO
  const bool valid = gps_.location.isValid();
  if (valid) {
    snap.lat_e6 = raw_degrees_to_e6(gps_.location.rawLat());
    snap.lon_e6 = raw_degrees_to_e6(gps_.location.rawLng());
    const uint32_t age_s = gps_.location.age() / 1000UL;
    snap.fix_age_s = (age_s >= 65535UL) ? 0xFFFFU : static_cast<uint16_t>(age_s);
    const uint32_t sats = gps_.satellites.isValid() ? gps_.satellites.value() : 0UL;
    snap.sats = (sats > 255UL) ? 255U : static_cast<uint8_t>(sats);
    snap.fix = (sats >= 4UL) ? LORA_FIX_3D : LORA_FIX_2D;
    if (gps_.hdop.isValid()) {
      const int32_t hdop_val = gps_.hdop.value();
      snap.hdop_x100 =
          (hdop_val < 0L) ? 0xFFFFU : (hdop_val > 65535L ? 65535U : static_cast<uint16_t>(hdop_val));
      snap.has_quality = true;
    }
  }
#else
  snap.fix = fallback_fix_;
  snap.lat_e6 = fallback_lat_e6_;
  snap.lon_e6 = fallback_lon_e6_;
  snap.fix_age_s = (fallback_fix_ != LORA_FIX_NONE) ? 0U : 0xFFFFU;
  snap.has_quality = (fallback_fix_ != LORA_FIX_NONE);
  snap.sats = fallback_sats_;
  snap.hdop_x100 = fallback_hdop_x100_;
#endif

  if (fix_override_ == 0) {
    snap.fix = LORA_FIX_NONE;
    snap.lat_e6 = 0;
    snap.lon_e6 = 0;
    snap.fix_age_s = 0xFFFFU;
  } else if (fix_override_ == 1) {
    snap.fix = LORA_FIX_2D;
  } else if (fix_override_ == 2) {
    snap.fix = LORA_FIX_3D;
  }
  return snap;
}

}  // namespace ob
