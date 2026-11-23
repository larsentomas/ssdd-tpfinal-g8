/**
 * @file collar_config.example.h
 * @brief Plantilla pública de configuración para el Collar Arduino Nano v3 (Grupo 8).
 */
#pragma once

#include <stdint.h>

// --- Identidad del Collar (Interfaz 1: DEV_ID = (grupo << 8) | collar) ---
#define COLLAR_GROUP_ID 8U
#define COLLAR_NUM 1U
#define DEFAULT_COLLAR_DEV_ID static_cast<uint16_t>(((COLLAR_GROUP_ID & 0xFFU) << 8U) | (COLLAR_NUM & 0xFFU))

// --- Versión de firmware anunciada por TLV 0x01 ---
#define COLLAR_FW_MAJOR 1U
#define COLLAR_FW_MINOR 0U
#define COLLAR_FW_PATCH 0U

// --- Temporización obligatoria de Interfaz 1 ---
#define COLLAR_DEFAULT_INTERVAL_S 15U
#define COLLAR_MIN_INTERVAL_S 5U
#define COLLAR_MAX_INTERVAL_S 3600U
#define COLLAR_POWER_SAVE_THRESHOLD_S 100U
#define COLLAR_RX_WINDOW_MS 500UL
#define COLLAR_REBOOT_FLAG_FRAMES 3U

// --- Selección de transporte y GPS ---
// 1 = RadioSim UART 115200 8N1 (Wokwi / pruebas cruzadas serie)
// 0 = RadioLoRa SX1278 Ra-01 (hardware real)
#define USE_RADIO_SIM 1
#define DISABLE_LORA_FALLBACK 0

// 1 = Ruta NMEA pregrabada en PROGMEM procesada con TinyGPS++
// 0 = Módulo GPS u-blox NEO-6M real vía SoftwareSerial
#define USE_SIM_GPS 1

#define RADIO_SIM_BAUD 115200UL

// --- Parámetros físicos obligatorios LoRa (Interfaz 1 - 433 MHz) ---
#define LORA_FREQUENCY_HZ 433175000L
#define LORA_BANDWIDTH_HZ 125000L
#define LORA_SPREADING_FACTOR 7
#define LORA_CODING_RATE_DENOM 5
#define LORA_SYNC_WORD 0x12
#define LORA_TX_POWER_DBM 14
#define LORA_PREAMBLE_LEN 8

// --- Pinout Arduino Nano v3 ---
// SPI hardware ATmega328P: SCK=13, MISO=12, MOSI=11
#define LORA_SCK_PIN 13
#define LORA_MISO_PIN 12
#define LORA_MOSI_PIN 11
#define LORA_SS_PIN 10
#define LORA_RST_PIN 9
#define LORA_DIO0_PIN 2

// GPS u-blox NEO-6M (cuando USE_SIM_GPS == 0)
#define GPS_RX_PIN 7
#define GPS_TX_PIN 8
#define GPS_BAUD 9600UL

// Avisos locales y batería
#define COLLAR_LED_PIN 4
#define COLLAR_BUZZER_PIN 5
#define COLLAR_BAT_ADC_PIN A0
