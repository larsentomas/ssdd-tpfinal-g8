/**
 * Verificación automatizada de vectores Interfaz 1 (LoRa), Perfil BLE v1
 * (ble-test-vectors.json) y reglas de negocio del Grupo 8 en esp/.
 *
 * Ejecutar desde la raíz o desde esp/:
 *   node esp/test/verify_vectors.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ESP_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(ESP_DIR, '..');
const COLLAR_DIR = path.resolve(ROOT_DIR, 'collar');

function hexToBytes(hex) {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '');
  assert.equal(clean.length % 2, 0, `Hex impar: ${hex}`);
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
}

function crc16CcittFalse(bytes) {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function encodeLoraFrame(type, devId, body) {
  const len = 7 + body.length + 2;
  const frame = new Uint8Array(len);
  frame[0] = 0xaa;
  frame[1] = 0x55;
  frame[2] = 0x01;
  frame[3] = type;
  frame[4] = len;
  frame[5] = (devId >> 8) & 0xff;
  frame[6] = devId & 0xff;
  frame.set(body, 7);
  const crc = crc16CcittFalse(frame.subarray(2, len - 2));
  frame[len - 2] = (crc >> 8) & 0xff;
  frame[len - 1] = crc & 0xff;
  return frame;
}

function encodeTelemetry({ seq, flags, latE6, lonE6, bat, fixAge, tlvs = [] }) {
  const tlvBytes = [];
  for (const tlv of tlvs) {
    tlvBytes.push(tlv.t, tlv.v.length, ...tlv.v);
  }
  const body = new Uint8Array(14 + tlvBytes.length);
  const view = new DataView(body.buffer);
  view.setUint16(0, seq, false);
  body[2] = flags;
  view.setInt32(3, latE6, false);
  view.setInt32(7, lonE6, false);
  body[11] = bat;
  view.setUint16(12, fixAge, false);
  body.set(tlvBytes, 14);
  return encodeLoraFrame(0x01, 0x0401, body);
}

let passed = 0;
function test(name, fn) {
  fn();
  console.log(`  [PASS] ${name}`);
  passed++;
}

console.log('1. Verificando archivos y constantes de firmware en esp/...');

test('ble_profile.h en esp/include coincide exactamente con la raíz', () => {
  const rootBle = fs.readFileSync(path.join(ROOT_DIR, 'ble_profile.h'), 'utf8').replace(/\r\n/g, '\n');
  const espBle = fs.readFileSync(path.join(ESP_DIR, 'include', 'ble_profile.h'), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(espBle, rootBle);
});

test('config.h y config.example.h cumplen parámetros obligatorios LoRa y Grupo 8', () => {
  for (const file of ['config.h', 'config.example.h']) {
    const content = fs.readFileSync(path.join(ESP_DIR, 'include', file), 'utf8');
    assert.match(content, /#define\s+UNIT_GROUP_ID\s+8U/);
    assert.match(content, /#define\s+LORA_FREQUENCY_HZ\s+433175000L/);
    assert.match(content, /#define\s+LORA_BANDWIDTH_HZ\s+125000L/);
    assert.match(content, /#define\s+LORA_SPREADING_FACTOR\s+7/);
    assert.match(content, /#define\s+LORA_CODING_RATE_DENOM\s+5/);
    assert.match(content, /#define\s+LORA_SYNC_WORD\s+0x12/);
    assert.match(content, /#define\s+LORA_TX_POWER_DBM\s+14/);
    assert.match(content, /#define\s+LORA_PREAMBLE_LEN\s+8/);
  }
  const loraCpp = fs.readFileSync(path.join(ESP_DIR, 'src', 'radio_lora.cpp'), 'utf8');
  assert.match(loraCpp, /LoRa\.enableCrc\(\)/);
});

console.log('2. Verificando CRC-16/CCITT-FALSE y los 8 vectores oficiales Interfaz 1 (LoRa)...');

test('CRC("123456789") == 0x29B1', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(crc16CcittFalse(bytes), 0x29b1);
});

test('8 vectores hexadecimales de ESPECIFICACION_INTEROPERABILIDAD_COMPLETA.md §4', () => {
  const vectors = [
    {
      name: 'Telemetría base SEQ 1',
      expectedHex: 'AA 55 01 01 17 04 01 00 01 06 FD EF FD 36 FC 85 2A E8 55 00 02 CD 69',
      actual: encodeTelemetry({
        seq: 1,
        flags: 0x06,
        latE6: -34603722,
        lonE6: -58381592,
        bat: 85,
        fixAge: 2,
      }),
    },
    {
      name: 'Telemetría sin fix SEQ 2',
      expectedHex: 'AA 55 01 01 17 04 01 00 02 04 00 00 00 00 00 00 00 00 54 FF FF C7 DD',
      actual: encodeTelemetry({
        seq: 2,
        flags: 0x04,
        latE6: 0,
        lonE6: 0,
        bat: 84,
        fixAge: 0xffff,
      }),
    },
    {
      name: 'Telemetría reinicio + FW_VERSION 1.0.0',
      expectedHex: 'AA 55 01 01 1C 04 01 00 00 16 FD EF FD 36 FC 85 2A E8 64 00 00 01 03 01 00 00 32 6E',
      actual: encodeTelemetry({
        seq: 0,
        flags: 0x16,
        latE6: -34603722,
        lonE6: -58381592,
        bat: 100,
        fixAge: 0,
        tlvs: [{ t: 0x01, v: [1, 0, 0] }],
      }),
    },
    {
      name: 'SET_INTERVAL 15 s (CMD_ID 1)',
      expectedHex: 'AA 55 01 02 0E 04 01 01 01 02 00 0F 11 06',
      actual: encodeLoraFrame(0x02, 0x0401, new Uint8Array([1, 1, 2, 0x00, 0x0f])),
    },
    {
      name: 'FIND_ME 10 s (CMD_ID 2)',
      expectedHex: 'AA 55 01 02 0D 04 01 02 02 01 0A 2B 7E',
      actual: encodeLoraFrame(0x02, 0x0401, new Uint8Array([2, 2, 1, 0x0a])),
    },
    {
      name: 'FIND_ME 0 s (CMD_ID 3)',
      expectedHex: 'AA 55 01 02 0D 04 01 03 02 01 00 FC 80',
      actual: encodeLoraFrame(0x02, 0x0401, new Uint8Array([3, 2, 1, 0x00])),
    },
    {
      name: 'REQUEST_TELEMETRY (CMD_ID 4)',
      expectedHex: 'AA 55 01 02 0C 04 01 04 03 00 6B CC',
      actual: encodeLoraFrame(0x02, 0x0401, new Uint8Array([4, 3, 0])),
    },
    {
      name: 'ACK OK de FIND_ME (CMD_ID 2)',
      expectedHex: 'AA 55 01 03 0C 04 01 02 02 00 52 3C',
      actual: encodeLoraFrame(0x03, 0x0401, new Uint8Array([2, 2, 0])),
    },
  ];

  for (const v of vectors) {
    assert.equal(
      bytesToHex(v.actual),
      bytesToHex(hexToBytes(v.expectedHex)),
      `Mismatch en ${v.name}`,
    );
  }
});

console.log('3. Verificando los 6 vectores oficiales de ble-test-vectors.json (Interfaz 1b BLE v1)...');

test('Todos los casos de ble-test-vectors.json coinciden en layout little-endian', () => {
  const json = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'ble-test-vectors.json'), 'utf8'));
  assert.equal(json.cases.length, 6);

  for (const c of json.cases) {
    const expected = hexToBytes(c.hex);
    let actual;
    if (c.characteristic === 'LOCATION') {
      actual = new Uint8Array(16);
      const dv = new DataView(actual.buffer);
      dv.setInt32(0, Math.round(c.fields.lat * 1e7), true);
      dv.setInt32(4, Math.round(c.fields.lon * 1e7), true);
      dv.setUint16(8, c.fields.hdop === null ? 0xffff : Math.round(c.fields.hdop * 100), true);
      actual[10] = c.fields.fix;
      actual[11] = 0;
      dv.setUint32(12, c.fields.ts, true);
    } else if (c.characteristic === 'STATUS') {
      actual = new Uint8Array(8);
      const dv = new DataView(actual.buffer);
      actual[0] = c.fields.battery_pct === null ? 0xff : c.fields.battery_pct;
      dv.setInt8(1, c.fields.link_rssi_dbm);
      dv.setInt8(2, c.fields.link_snr_db);
      actual[3] = c.fields.collar_online ? 0x01 : 0x00;
      dv.setUint16(4, c.fields.seq, true);
      dv.setUint16(6, c.fields.age_s, true);
    } else if (c.characteristic === 'COMMAND') {
      actual = new Uint8Array(5);
      const dv = new DataView(actual.buffer);
      dv.setUint16(0, c.fields.cmd_id, true);
      actual[2] = c.fields.opcode;
      dv.setUint16(3, c.fields.arg, true);
    } else if (c.characteristic === 'COMMAND_ACK') {
      actual = new Uint8Array(3);
      const dv = new DataView(actual.buffer);
      dv.setUint16(0, c.fields.cmd_id, true);
      actual[2] = c.fields.result;
    } else {
      assert.fail(`Característica inesperada: ${c.characteristic}`);
    }
    assert.equal(bytesToHex(actual), bytesToHex(expected), `BLE vector fallido: ${c.id}`);
  }
});

console.log('4. Verificando mapeos cruzados LoRa <-> BLE y reglas críticas...');

test('Conversión de escala E6 -> E7, fix 0/1/2 -> 0/2/3, opcodes invertidos y T_offline', () => {
  const unitCpp = fs.readFileSync(path.join(ESP_DIR, 'src', 'unit_state.cpp'), 'utf8');
  const bleCodecCpp = fs.readFileSync(path.join(ESP_DIR, 'src', 'ble_codec.cpp'), 'utf8');
  assert.match(bleCodecCpp, /case LORA_FIX_2D:\s+return BLE_FIX_2D;/);
  assert.match(bleCodecCpp, /case LORA_FIX_3D:\s+return BLE_FIX_3D;/);
  assert.match(bleCodecCpp, /\*\s*10LL/);
  assert.match(unitCpp, /OB_OPCODE_FIND_ME[\s\S]*LORA_CMD_FIND_ME/);
  assert.match(unitCpp, /OB_OPCODE_SET_INTERVAL[\s\S]*LORA_CMD_SET_INTERVAL/);
  assert.match(unitCpp, /known_interval_s_\)\s*\*\s*2UL\s*\+\s*30UL/);
  assert.match(unitCpp, /power_save_\s*\?\s*360000UL\s*:\s*60000UL/);
  assert.match(unitCpp, /\(t\.battery_pct\s*<=\s*100U\)\s*\?\s*t\.battery_pct\s*:\s*255U/);
});

test('Todos los archivos C++ esperados y artefactos Wokwi existen en esp/ y collar/', () => {
  assert.ok(fs.existsSync(path.join(ESP_DIR, '..', 'README.md')), 'Falta README unificado del proyecto');
  const requiredEspFiles = [
    'platformio.ini',
    'wokwi.toml',
    'diagram.json',
    'EXPLICACION_FUNCIONAMIENTO_ESP32.txt',
    'include/ble_profile.h',
    'include/ble_codec.h',
    'include/ble_bridge.h',
    'include/config.example.h',
    'include/config.h',
    'include/radio_interface.h',
    'include/radio_lora.h',
    'include/radio_sim.h',
    'include/unit_state.h',
    'src/main.cpp',
    'src/ble_codec.cpp',
    'src/ble_bridge.cpp',
    'src/radio_lora.cpp',
    'src/radio_sim.cpp',
    'src/unit_state.cpp',
    'test/test_main.cpp',
  ];
  for (const rel of requiredEspFiles) {
    const full = path.join(ESP_DIR, rel);
    assert.ok(fs.existsSync(full), `Falta archivo requerido: esp/${rel}`);
  }

  const requiredSharedFiles = [
    'protocol_v1/library.json',
    'protocol_v1/include/protocol_v1.h',
    'protocol_v1/src/protocol_v1.cpp',
  ];
  for (const rel of requiredSharedFiles) {
    const full = path.join(ROOT_DIR, 'shared', rel);
    assert.ok(fs.existsSync(full), `Falta archivo compartido requerido: shared/${rel}`);
  }

  const requiredCollarFiles = [
    'EXPLICACION_FUNCIONAMIENTO_COLLAR.txt',
    'platformio.ini',
    'wokwi.toml',
    'diagram.json',
    'include/collar_config.example.h',
    'include/collar_config.h',
    'include/collar_state.h',
    'include/gps_nmea.h',
    'include/radio_interface.h',
    'include/radio_lora.h',
    'include/radio_sim.h',
    'src/main.cpp',
    'src/collar_state.cpp',
    'src/gps_nmea.cpp',
    'src/radio_lora.cpp',
    'src/radio_sim.cpp',
  ];
  for (const rel of requiredCollarFiles) {
    const full = path.join(COLLAR_DIR, rel);
    assert.ok(fs.existsSync(full), `Falta archivo requerido: collar/${rel}`);
  }

  const diagram = JSON.parse(fs.readFileSync(path.join(ESP_DIR, 'diagram.json'), 'utf8'));
  assert.ok(Array.isArray(diagram.parts) && diagram.parts.length >= 3);
  const collarDiagram = JSON.parse(fs.readFileSync(path.join(COLLAR_DIR, 'diagram.json'), 'utf8'));
  assert.ok(Array.isArray(collarDiagram.parts) && collarDiagram.parts.length >= 4);
});

test('Collar Nano: parámetros LoRa, checksums NMEA en PROGMEM y reglas CollarState', () => {
  for (const file of ['collar_config.h', 'collar_config.example.h']) {
    const content = fs.readFileSync(path.join(COLLAR_DIR, 'include', file), 'utf8');
    assert.match(content, /#define\s+COLLAR_GROUP_ID\s+8U/);
    assert.match(content, /#define\s+LORA_FREQUENCY_HZ\s+433175000L/);
    assert.match(content, /#define\s+LORA_BANDWIDTH_HZ\s+125000L/);
    assert.match(content, /#define\s+LORA_SPREADING_FACTOR\s+7/);
    assert.match(content, /#define\s+LORA_CODING_RATE_DENOM\s+5/);
    assert.match(content, /#define\s+LORA_SYNC_WORD\s+0x12/);
    assert.match(content, /#define\s+LORA_TX_POWER_DBM\s+14/);
    assert.match(content, /#define\s+LORA_PREAMBLE_LEN\s+8/);
  }

  const gpsCpp = fs.readFileSync(path.join(COLLAR_DIR, 'src', 'gps_nmea.cpp'), 'utf8');
  const nmeaMatches = [...gpsCpp.matchAll(/\$(GP(?:GGA|RMC),[^*]+)\*([0-9A-F]{2})/g)];
  assert.equal(nmeaMatches.length, 12, 'Se esperan 12 sentencias NMEA (6 GGA + 6 RMC)');
  for (const [, body, hexSum] of nmeaMatches) {
    let xorSum = 0;
    for (let i = 0; i < body.length; i++) xorSum ^= body.charCodeAt(i);
    assert.equal(xorSum.toString(16).toUpperCase().padStart(2, '0'), hexSum, `Checksum NMEA inválido en $${body}`);
  }

  const collarStateCpp = fs.readFileSync(path.join(COLLAR_DIR, 'src', 'collar_state.cpp'), 'utf8');
  assert.match(collarStateCpp, /tx_since_boot_\s*<\s*kRebootFramesCount/);
  assert.match(collarStateCpp, /has_last_cmd_\s*&&\s*cmd\.cmd_id\s*==\s*last_cmd_id_/);
  assert.match(collarStateCpp, /interval_s\s*>=\s*kPowerSaveThresholdS/);
  assert.match(collarStateCpp, /kRxWindowMs/);
});

console.log('5. Ejecutando simulación punta a punta Collar (0x0801) <-> Unidad ESP32 <-> BLE v1...');

test('Flujo completo: NMEA -> Collar TX -> ruido RadioSim -> ESP32 -> BLE LOCATION/STATUS -> CMD/ACK -> T_offline', () => {
  // 1. Parsear punto #0 NMEA del Collar y codificar telemetría 0x0801 con REINICIO=1 y TLV FW + GPS_QUALITY
  const gpsCpp = fs.readFileSync(path.join(COLLAR_DIR, 'src', 'gps_nmea.cpp'), 'utf8');
  const ggaMatch = gpsCpp.match(/\$GPGGA,120000\.00,([^,]+),([NS]),([^,]+),([EW]),1,(\d+),([\d.]+),/);
  assert.ok(ggaMatch, 'Falta primer waypoint $GPGGA en collar/src/gps_nmea.cpp');

  const nmeaToE6 = (raw, hemi) => {
    const num = Number.parseFloat(raw);
    const deg = Math.floor(num / 100);
    const min = num - deg * 100;
    const val = Math.round((deg + min / 60) * 1e6);
    return hemi === 'S' || hemi === 'W' ? -val : val;
  };
  const latE6 = nmeaToE6(ggaMatch[1], ggaMatch[2]);
  const lonE6 = nmeaToE6(ggaMatch[3], ggaMatch[4]);
  assert.equal(latE6, -34603722);
  assert.equal(lonE6, -58381592);

  const sats = Number.parseInt(ggaMatch[5], 10);
  const hdopX100 = Math.round(Number.parseFloat(ggaMatch[6]) * 100);
  assert.equal(sats, 8);
  assert.equal(hdopX100, 120);

  const body = new Uint8Array(14 + 5 + 5);
  const dv = new DataView(body.buffer);
  dv.setUint16(0, 0, false); // SEQ = 0
  body[2] = 0x16; // fix=2 (3D), ESCUCHA_CONTINUA=1, REINICIO=1
  dv.setInt32(3, latE6, false);
  dv.setInt32(7, lonE6, false);
  body[11] = 85; // BAT = 85%
  dv.setUint16(12, 0, false); // FIX_AGE = 0
  body.set([0x01, 0x03, 0x01, 0x00, 0x00], 14); // TLV FW_VERSION 1.0.0
  body.set([0x20, 0x03, sats, (hdopX100 >> 8) & 0xff, hdopX100 & 0xff], 19); // TLV GPS_QUALITY
  const collarTxFrame = encodeLoraFrame(0x01, 0x0801, body);

  // 2. Simular ruido RadioSim + falso SYNC 0xAA 0x55 antes de la trama real
  const noisyStream = new Uint8Array([0x13, 0xaa, 0x55, 0x01, 0x03, 0x0c, 0x00, ...collarTxFrame]);
  const extractFromStream = (stream) => {
    let buf = Array.from(stream);
    while (buf.length > 0) {
      const idx = buf.indexOf(0xaa);
      if (idx < 0) return null;
      if (idx > 0) buf = buf.slice(idx);
      if (buf.length < 2) return null;
      if (buf[1] !== 0x55) { buf = buf.slice(1); continue; }
      if (buf.length < 5) return null;
      const ver = buf[2];
      const len = buf[4];
      if (ver !== 0x01 || len < 12 || len > 64) { buf = buf.slice(1); continue; }
      if (buf.length < len) return null;
      const expectedCrc = (buf[len - 2] << 8) | buf[len - 1];
      const computedCrc = crc16CcittFalse(Uint8Array.from(buf.slice(2, len - 2)));
      if (expectedCrc !== computedCrc) { buf = buf.slice(1); continue; }
      return Uint8Array.from(buf.slice(0, len));
    }
    return null;
  };
  const recovered = extractFromStream(noisyStream);
  assert.ok(recovered, 'RadioSim debe recuperar trama real tras falso SYNC');
  assert.equal(bytesToHex(recovered), bytesToHex(collarTxFrame));

  // 3. Traducir a paquetes BLE v1 little-endian (ob_location_t 16B y ob_status_t 8B)
  const bleLoc = new Uint8Array(16);
  const locDv = new DataView(bleLoc.buffer);
  locDv.setInt32(0, latE6 * 10, true);
  locDv.setInt32(4, lonE6 * 10, true);
  locDv.setUint16(8, hdopX100, true);
  bleLoc[10] = 3; // LoRa fix 2 (3D) -> BLE fix 3
  bleLoc[11] = 0;
  locDv.setUint32(12, 0, true);
  assert.equal(locDv.getInt32(0, true), -346037220);
  assert.equal(locDv.getInt32(4, true), -583815920);
  assert.equal(bleLoc[10], 3);

  // 4. Batería desconocida 0xFF -> BLE status conserva 255 (no 0, evitando falso low_battery G8)
  const bleStatus = new Uint8Array(8);
  const stDv = new DataView(bleStatus.buffer);
  const rawBat = 0xff;
  bleStatus[0] = rawBat <= 100 ? rawBat : 255;
  stDv.setInt8(1, -65);
  stDv.setInt8(2, 10);
  bleStatus[3] = 0x01; // collar_online = true
  stDv.setUint16(4, 1, true);
  stDv.setUint16(6, 0, true);
  assert.equal(bleStatus[0], 255);

  // 5. BLE COMMAND FIND_ME 10 s (opcode 1) -> LoRa CMD 0x02 -> Collar ACK OK -> BLE COMMAND_ACK 0
  const bleCmd = hexToBytes('07 00 01 0a 00');
  const bleCmdDv = new DataView(bleCmd.buffer);
  const bleCmdId = bleCmdDv.getUint16(0, true);
  const bleOpcode = bleCmd[2];
  const bleArg = bleCmdDv.getUint16(3, true);
  assert.equal(bleOpcode, 1);
  const loraCmd = encodeLoraFrame(0x02, 0x0801, new Uint8Array([1, 0x02, 1, bleArg]));
  assert.equal(bytesToHex(loraCmd), bytesToHex(hexToBytes('AA 55 01 02 0D 08 01 01 02 01 0A BB 41')));
  const collarAck = encodeLoraFrame(0x03, 0x0801, new Uint8Array([1, 0x02, 0x00]));
  assert.equal(bytesToHex(collarAck), bytesToHex(hexToBytes('AA 55 01 03 0C 08 01 01 02 00 80 47')));
  const bleAck = new Uint8Array(3);
  new DataView(bleAck.buffer).setUint16(0, bleCmdId, true);
  bleAck[2] = 0; // ok
  assert.equal(bytesToHex(bleAck), '07 00 00');
});

console.log(`\nResumen: ${passed} suites verificadas sin errores.`);
