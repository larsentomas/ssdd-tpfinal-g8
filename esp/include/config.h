/**
 * @file config.h
 * @brief Configuración activa de la Unidad ESP32 (valores seguros para simulación y placa).
 */
#pragma once

#include <stdint.h>

// Identidad por defecto: Grupo 8, Collar 1 -> DEV_ID = 0x0801
#ifndef UNIT_GROUP_ID
#define UNIT_GROUP_ID 8U
#endif

#ifndef UNIT_COLLAR_NUM
#define UNIT_COLLAR_NUM 1U
#endif

#define DEFAULT_LINKED_DEV_ID static_cast<uint16_t>(((UNIT_GROUP_ID & 0xFFU) << 8U) | (UNIT_COLLAR_NUM & 0xFFU))

// Identidad BLE v1
#ifndef USE_HW_UID
#define USE_HW_UID 1
#endif

#define DEFAULT_UNIT_UID_BYTES {0xA1, 0xB2, 0xC3, 0xD4, 0xE5, 0xF6}
#define UNIT_DEFAULT_FW_VERSION "1.0.0"

// Transporte de radio: 1 = RadioSim (Wokwi / UART), 0 = RadioLoRa (SX1278 Ra-01)
#ifndef USE_RADIO_SIM
#define USE_RADIO_SIM 1
#endif

#ifndef DISABLE_LORA_FALLBACK
#define DISABLE_LORA_FALLBACK 0
#endif

#ifndef RADIO_SIM_USE_UART2
#define RADIO_SIM_USE_UART2 0
#endif

#define RADIO_SIM_BAUD 115200
#define RADIO_SIM_RX_PIN 16
#define RADIO_SIM_TX_PIN 17

// Parámetros físicos obligatorios LoRa (Interfaz 1 - 433 MHz)
#define LORA_FREQUENCY_HZ 433175000L
#define LORA_BANDWIDTH_HZ 125000L
#define LORA_SPREADING_FACTOR 7
#define LORA_CODING_RATE_DENOM 5
#define LORA_SYNC_WORD 0x12
#define LORA_TX_POWER_DBM 14
#define LORA_PREAMBLE_LEN 8

// Pinout Wemos D1 R32 (ESP32) + SX1278 Ra-01
#define LORA_SCK_PIN 18
#define LORA_MISO_PIN 19
#define LORA_MOSI_PIN 23
#define LORA_SS_PIN 5
#define LORA_RST_PIN 14
#define LORA_DIO0_PIN 26

// Avisos locales en Unidad
#define UNIT_LED_PIN 2
#define UNIT_BUZZER_PIN 25
#define UNIT_STATUS_PRINT_INTERVAL_MS 5000UL
#define UNIT_WDT_TIMEOUT_S 10

#define RADIOSIM_DEFAULT_RSSI_DBM (-65)
#define RADIOSIM_DEFAULT_SNR_DB 10
