/**
 * @file ble_codec.h
 * @brief Serialización little-endian y conversiones LoRa (Interfaz 1) <-> BLE v1 (ob.lora.unit).
 */
#pragma once

#include <stddef.h>
#include <stdint.h>

#include "ble_profile.h"
#include "protocol_v1.h"

namespace ob {

constexpr size_t BLE_LOCATION_BYTES = 16;
constexpr size_t BLE_STATUS_BYTES = 8;
constexpr size_t BLE_COMMAND_BYTES = 5;
constexpr size_t BLE_ACK_BYTES = 3;

constexpr uint8_t BLE_FIX_NONE = 0;
constexpr uint8_t BLE_FIX_2D = 2;
constexpr uint8_t BLE_FIX_3D = 3;

constexpr uint8_t BLE_ACK_OK = 0;
constexpr uint8_t BLE_ACK_BUSY = 1;
constexpr uint8_t BLE_ACK_UNSUPPORTED = 2;
constexpr uint8_t BLE_ACK_NO_RESPONSE = 3;

uint16_t read_u16_le(const uint8_t* p);
uint32_t read_u32_le(const uint8_t* p);
int32_t read_i32_le(const uint8_t* p);
void write_u16_le(uint8_t* p, uint16_t v);
void write_u32_le(uint8_t* p, uint32_t v);
void write_i32_le(uint8_t* p, int32_t v);

void encode_location_le(const ob_location_t& loc, uint8_t out[BLE_LOCATION_BYTES]);
bool decode_location_le(const uint8_t* in, size_t len, ob_location_t& out);

void encode_status_le(const ob_status_t& st, uint8_t out[BLE_STATUS_BYTES]);
bool decode_status_le(const uint8_t* in, size_t len, ob_status_t& out);

void encode_command_le(const ob_command_t& cmd, uint8_t out[BLE_COMMAND_BYTES]);
bool decode_command_le(const uint8_t* in, size_t len, ob_command_t& out);

void encode_ack_le(const ob_ack_t& ack, uint8_t out[BLE_ACK_BYTES]);
bool decode_ack_le(const uint8_t* in, size_t len, ob_ack_t& out);

/**
 * @brief Formatea el nombre de anuncio BLE "OB-XXXX" con los últimos 4 hex del UID.
 */
void format_ble_adv_name(const uint8_t uid[6], char out_name[8]);

/**
 * @brief Convierte un arreglo UUID de 16 bytes de ble_profile.h al formato estándar string.
 */
void format_uuid_str(const uint8_t uuid_bytes[16], char out_str[37]);

/**
 * @brief Traduce el campo FIX de Interfaz 1 (0=none, 1=2D, 2=3D) al Perfil BLE v1 (0, 2, 3).
 */
uint8_t lora_fix_to_ble_fix(uint8_t lora_fix);

/**
 * @brief Convierte telemetría LoRa (grados * 10^6) a ob_location_t BLE (grados * 10^7).
 */
void telemetry_to_ble_location(
    const TelemetryData& telemetry,
    uint32_t unix_ts,
    ob_location_t& out_loc);

/**
 * @brief Mapea el resultado ACK de Interfaz 1 (0x00..0x03) al código de resultado BLE v1.
 */
uint8_t lora_ack_to_ble_result(uint8_t lora_result);

}  // namespace ob
