/**
 * @file config.example.h
 * @brief Plantilla pública de configuración para la Unidad ESP32 (Grupo 8).
 *
 * Copiar a `config.h` y ajustar `UNIT_GROUP_ID`, `UNIT_COLLAR_NUM` (para pruebas
 * cruzadas entre grupos) y `USE_RADIO_SIM` según corresponda.
 * No almacenar claves ni secretos reales en este archivo ni en proyectos públicos de Wokwi.
 */
#pragma once

#include <stdint.h>

// --- Identidad del collar vinculado (Interfaz 1: DEV_ID = (grupo << 8) | collar) ---
#define UNIT_GROUP_ID 8U
#define UNIT_COLLAR_NUM 1U
#define DEFAULT_LINKED_DEV_ID static_cast<uint16_t>(((UNIT_GROUP_ID & 0xFFU) << 8U) | (UNIT_COLLAR_NUM & 0xFFU))

// --- Identidad de la Unidad en Ovenbird (BLE v1) ---
// En placa ESP32 real con USE_HW_UID = 1 se lee la MAC Bluetooth de fábrica.
// En Wokwi o con USE_HW_UID = 0 se utiliza el UID público de prueba.
#define USE_HW_UID 1
#define DEFAULT_UNIT_UID_BYTES {0xA1, 0xB2, 0xC3, 0xD4, 0xE5, 0xF6}
#define UNIT_DEFAULT_FW_VERSION "1.0.0"

// --- Selección de transporte de radio ---
// 1 = RadioSim por puerto serie (115200 8N1, simulación en Wokwi o pruebas cruzadas UART)
// 0 = RadioLoRa por módulo SX1278 Ra-01 (con fallback a RadioSim si DISABLE_LORA_FALLBACK == 0)
#define USE_RADIO_SIM 1
#define DISABLE_LORA_FALLBACK 0

// Si USE_RADIO_SIM == 1 y RADIO_SIM_USE_UART2 == 1, RadioSim usa Serial2 (GPIO 16 RX / 17 TX)
// dejando Serial (USB) libre para logs y puente de diagnóstico BLE en Wokwi.
// Si RADIO_SIM_USE_UART2 == 0, RadioSim comparte el puerto Serial principal (115200 8N1).
#define RADIO_SIM_USE_UART2 0
#define RADIO_SIM_BAUD 115200
#define RADIO_SIM_RX_PIN 16
#define RADIO_SIM_TX_PIN 17

// --- Parámetros físicos obligatorios LoRa (Interfaz 1 - 433 MHz) ---
#define LORA_FREQUENCY_HZ 433175000L
#define LORA_BANDWIDTH_HZ 125000L
#define LORA_SPREADING_FACTOR 7
#define LORA_CODING_RATE_DENOM 5
#define LORA_SYNC_WORD 0x12
#define LORA_TX_POWER_DBM 14
#define LORA_PREAMBLE_LEN 8

// --- Pinout por defecto Wemos D1 R32 (ESP32) + SX1278 Ra-01 ---
#define LORA_SCK_PIN 18
#define LORA_MISO_PIN 19
#define LORA_MOSI_PIN 23
#define LORA_SS_PIN 5
#define LORA_RST_PIN 14
#define LORA_DIO0_PIN 26

// --- Avisos locales de la Unidad ---
#define UNIT_LED_PIN 2
#define UNIT_BUZZER_PIN 25
#define UNIT_STATUS_PRINT_INTERVAL_MS 5000UL
#define UNIT_WDT_TIMEOUT_S 10

// --- Valores RF por defecto cuando opera RadioSim ---
#define RADIOSIM_DEFAULT_RSSI_DBM (-65)
#define RADIOSIM_DEFAULT_SNR_DB 10
