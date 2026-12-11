#pragma once

#include <Arduino.h>
#include <cstring>
#include <driver/i2s_std.h>
#include <esp_heap_caps.h>
#include <esp_rom_crc.h>

namespace gota_audio {

constexpr uint32_t sampleRate = 16000;
constexpr size_t recordSamples = sampleRate * 5;
constexpr size_t maxSamples = sampleRate * 10;
constexpr size_t chunkFrames = 256;

inline void reportDriverError(const char *operation, esp_err_t error) {
  Serial.printf("ERR AUDIO %s %s\r\n", operation, esp_err_to_name(error));
}

class Channel {
 public:
  i2s_chan_handle_t handle = nullptr;
  volatile bool overflow = false;

  static bool IRAM_ATTR overflowed(i2s_chan_handle_t, i2s_event_data_t *, void *context) {
    static_cast<Channel *>(context)->overflow = true;
    return false;
  }

  esp_err_t begin(bool capture, bool streaming = false) {
    const i2s_port_t port = capture ? I2S_NUM_0 : I2S_NUM_1;
    i2s_chan_config_t channel = I2S_CHANNEL_DEFAULT_CONFIG(port, I2S_ROLE_MASTER);
    channel.dma_desc_num = streaming ? 12 : 4;
    channel.dma_frame_num = chunkFrames;
    channel.auto_clear = true;
    esp_err_t result = i2s_new_channel(&channel, capture ? nullptr : &handle,
                                      capture ? &handle : nullptr);
    if (result != ESP_OK) {
      return result;
    }
    i2s_std_config_t config = {};
    config.clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(sampleRate);
    config.slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(
        capture ? I2S_DATA_BIT_WIDTH_32BIT : I2S_DATA_BIT_WIDTH_16BIT,
        I2S_SLOT_MODE_STEREO);
    config.gpio_cfg.mclk = I2S_GPIO_UNUSED;
    config.gpio_cfg.bclk = capture ? GPIO_NUM_4 : GPIO_NUM_15;
    config.gpio_cfg.ws = capture ? GPIO_NUM_5 : GPIO_NUM_16;
    config.gpio_cfg.din = capture ? GPIO_NUM_6 : I2S_GPIO_UNUSED;
    config.gpio_cfg.dout = capture ? I2S_GPIO_UNUSED : GPIO_NUM_7;
    result = i2s_channel_init_std_mode(handle, &config);
    if (result == ESP_OK && streaming) {
      i2s_event_callbacks_t callbacks = {};
      callbacks.on_recv_q_ovf = overflowed;
      result = i2s_channel_register_event_callback(handle, &callbacks, this);
    }
    return result == ESP_OK ? i2s_channel_enable(handle) : result;
  }

  ~Channel() {
    if (handle) {
      i2s_channel_disable(handle);
      i2s_del_channel(handle);
    }
  }
};

inline void streamPcm(void (*setFace)(uint8_t), bool (*pollWakeTouch)(),
                      void (*requestFace)(uint8_t), char (*takeConfirmation)(),
                      bool (*getTouchPoint)(uint16_t *), void (*pulse)(),
                      void (*meter)(const int16_t *, size_t)) {
  // The hardware UART divisor may return a rounded effective baud rate.
  if (Serial.baudRate() < 900000) {
    Serial.println("ERR STREAM BAUD");
    return;
  }
  Channel microphone;
  const esp_err_t result = microphone.begin(true, true);
  if (result != ESP_OK) {
    reportDriverError("MIC", result);
    return;
  }
  struct Packet {
    char magic[4];
    uint32_t sequence;
    int16_t mono[512];
    uint32_t crc;
  };
  static_assert(sizeof(Packet) == 1036, "Unexpected PCM packet layout");
  static Packet packet = {{'Y', 'P', 'C', 'M'}, 0, {}, 0};
  static int32_t stereo[512 * 2];
  packet.sequence = 0;
  unsigned warmup = 8;
  uint32_t lastHost = millis();
  uint32_t endCode = 0;
  bool stop = false;
  Serial.println("OK STREAM 16000 512");
  while (!stop) {
    for (size_t i = 0; i < 32 && Serial.available(); ++i) {
      const int command = Serial.read();
      if (command == 'Q') {
        stop = true;
        break;
      }
      if (command == 'K' || command == 'L' || command == 'I') {
        lastHost = millis();
        pulse();
        if (command == 'L') {
          setFace(2);
        } else if (command == 'I') {
          setFace(1);
        }
      }
      if (command == '1' || command == '3' || command == '5' || command == '8') {
        setFace(command - '0');
      }
      if (command == 'a' || command == 'c' || command == 'e' ||
          (command >= 'h' && command <= 'l')) {
        requestFace(command - 'a' + 1);
      }
    }
    if (stop) {
      break;
    }
    if (millis() - lastHost >= 2500 || microphone.overflow) {
      endCode = microphone.overflow ? 2 : 1;
      break;
    }
    size_t bytesRead = 0;
    if (i2s_channel_read(microphone.handle, stereo, sizeof(stereo), &bytesRead, 150) != ESP_OK ||
        bytesRead != sizeof(stereo)) {
      endCode = 3;
      break;
    }
    if (warmup) {
      --warmup;
      continue;
    }
    const bool touched = pollWakeTouch();
    const char acknowledgement = takeConfirmation();
    uint16_t point[2];
    const bool coordinates = touched && getTouchPoint(point);
    if (coordinates) {
      memcpy(packet.magic, "YXY0", sizeof(packet.magic));
      if (acknowledgement) packet.magic[3] = acknowledgement;
    } else if (acknowledgement) {
      memcpy(packet.magic, touched ? "YAT0" : "YAC0", sizeof(packet.magic));
      packet.magic[3] = acknowledgement;
    } else {
      memcpy(packet.magic, touched ? "YTCH" : "YPCM", sizeof(packet.magic));
    }
    for (size_t i = 0; i < 512; ++i) {
      packet.mono[i] = static_cast<int16_t>(stereo[2 * i] >> 16);
    }
    meter(packet.mono, 512);
    const auto *bytes = reinterpret_cast<const uint8_t *>(&packet);
    packet.crc = touched || acknowledgement ? esp_rom_crc32_le(0, bytes, sizeof(packet) - 4)
                                            : esp_rom_crc32_le(0, bytes + 4, sizeof(packet) - 8);
    if (coordinates) {
      const auto *location = reinterpret_cast<const uint8_t *>(point);
      packet.crc = esp_rom_crc32_le(packet.crc, location, sizeof(point));
      Serial.write(bytes, sizeof(packet) - sizeof(packet.crc));
      Serial.write(location, sizeof(point));
      Serial.write(reinterpret_cast<const uint8_t *>(&packet.crc), sizeof(packet.crc));
    } else {
      Serial.write(bytes, sizeof(packet));
    }
    ++packet.sequence;
  }
  if (endCode) {
    setFace(1);
  }
  Serial.write(reinterpret_cast<const uint8_t *>("YEND"), 4);
  Serial.write(reinterpret_cast<const uint8_t *>(&packet.sequence), 4);
  Serial.write(reinterpret_cast<const uint8_t *>(&endCode), 4);
}

inline esp_err_t capturePcm(int16_t *pcm) {
  Channel microphone;
  esp_err_t result = microphone.begin(true);
  if (result != ESP_OK) {
    return result;
  }
  int32_t stereo[chunkFrames * 2];
  constexpr size_t warmupFrames = 4096;  // 2^18 bit clocks at 64 clocks per frame.
  for (size_t offset = 0; offset < warmupFrames + recordSamples;) {
    const size_t frames = min(chunkFrames, warmupFrames + recordSamples - offset);
    size_t received = 0;
    result = i2s_channel_read(microphone.handle, stereo, frames * 8, &received, 250);
    if (result != ESP_OK || received != frames * 8) {
      return result == ESP_OK ? ESP_ERR_INVALID_SIZE : result;
    }
    for (size_t index = 0; index < frames; ++index, ++offset) {
      if (offset >= warmupFrames) {
        // L/R is grounded. The left slot holds signed 24-bit audio at bits 31:8.
        // Keep its most significant 16 bits and discard the eight low audio bits.
        pcm[offset - warmupFrames] = static_cast<int16_t>(stereo[index * 2] >> 16);
      }
    }
  }
  return ESP_OK;
}

inline esp_err_t playPcm(const int16_t *pcm, size_t samples, void (*setFace)(uint8_t),
                         void (*setMouth)(int), void (*pulse)()) {
  Channel amplifier;
  esp_err_t result = amplifier.begin(false);
  if (result != ESP_OK) {
    return result;
  }
  setFace(4);
  if (setMouth) {
    setMouth(0);
  }
  int16_t stereo[chunkFrames * 2];
  uint64_t energy = 0;
  size_t window = 0;
  unsigned level = 0;
  unsigned envelope = 0;
  // Pad the tail with silence so all audible samples leave the DMA before shutdown.
  for (size_t offset = 0; offset < samples + 2048;) {
    while (Serial.peek() == 0x1e) {
      Serial.read();
      pulse();
    }
    const size_t frames = min(chunkFrames, samples + 2048 - offset);
    for (size_t index = 0; index < frames; ++index, ++offset) {
      const int16_t scaled = offset < samples ? pcm[offset] / 8 : 0;
      stereo[index * 2] = stereo[index * 2 + 1] = scaled;
      if (setMouth) {
        energy += static_cast<int32_t>(scaled) * scaled;
      }
    }
    size_t written = 0;
    result = i2s_channel_write(amplifier.handle, stereo, frames * 4, &written, 250);
    if (result != ESP_OK || written != frames * 4) {
      setFace(1);
      if (setMouth) setMouth(-1);
      return result == ESP_OK ? ESP_ERR_INVALID_SIZE : result;
    }
    window += frames;
    if (setMouth && window >= 1024) {
      const unsigned mean = energy / window;
      envelope = mean < 144 ? 0 : (mean + envelope) / 2;
      const unsigned next = (envelope > 144) + (envelope > 3600) + (envelope > 22500) +
                            (envelope > 90000);
      if (next != level) {
        setMouth(next);
        level = next;
      }
      energy = window = 0;
    }
  }
  setFace(1);
  if (setMouth) setMouth(-1);
  return ESP_OK;
}

inline constexpr uint32_t festiveCycleMs = 45000;

inline uint8_t festiveFace(uint32_t elapsed) {
  if (elapsed < 20000) return 60;
  if (elapsed < 30000) return 59;
  if (elapsed < 40000) return 13;
  return 69;
}

inline void playMusic(void (*setFace)(uint8_t), bool (*pauseTouch)(), bool panelTwoFace,
                      void (*pulse)(), void (*probeHud)(bool), bool festive, uint32_t elapsed) {
  Channel amplifier;
  esp_err_t status = amplifier.begin(false);
  if (status != ESP_OK) {
    reportDriverError("AMP", status);
    return;
  }
  constexpr size_t blockSize = 512;
  int16_t pcm[blockSize];
  int16_t stereo[blockSize * 2];
  int16_t last = 0;
  unsigned blocks = 0;
  int envelope = 0;
  uint32_t lastBeat = millis();
  bool happy = true;
  const char *outcome = "OK MUSIC DONE";
  Serial.println("OK MUSIC 512");
  uint8_t currentFace = festive ? festiveFace(elapsed) : panelTwoFace ? 13 : 5;
  setFace(currentFace);
  while (true) {
    if (pauseTouch()) {
      outcome = "OK MUSIC PAUSED";
      break;
    }
    Serial.println("BLOCK");
    // Read the tag and its fixed-size block without interpreting PCM as commands.
    uint8_t tag = 0;
    Serial.setTimeout(700);
    if (Serial.readBytes(&tag, 1) != 1) {
      outcome = "ERR MUSIC RX_TIMEOUT";
      break;
    }
    if (tag == 'Q' || tag == 'P') {
      if (tag == 'P') outcome = "OK MUSIC PAUSED";
      break;
    }
    if ((tag == 'S' || tag == 'V') && probeHud) {
      probeHud(tag == 'V');
      continue;
    }
    if (tag != 'D' || Serial.readBytes(reinterpret_cast<uint8_t *>(pcm), sizeof(pcm)) != sizeof(pcm)) {
      outcome = "ERR MUSIC BLOCK";
      break;
    }
    pulse();
    int energy = 0;
    for (size_t i = 0; i < blockSize; ++i) {
      // The limit is enforced even when a different host sends full-scale PCM.
      int sample = constrain(static_cast<int>(pcm[i]), -22937, 22937) / 8;
      if (blocks == 0) sample = sample * static_cast<int>(i) / static_cast<int>(blockSize);
      energy += abs(sample);
      last = sample;
      stereo[2*i] = stereo[2*i+1] = last;
    }
    size_t written = 0;
    status = i2s_channel_write(amplifier.handle, stereo, sizeof(stereo), &written, 250);
    if (status != ESP_OK || written != sizeof(stereo)) {
      outcome = "ERR MUSIC I2S";
      break;
    }
    const int mean = energy / blockSize;
    const uint32_t now = millis();
    if (festive) {
      // Each accepted block represents 32 ms at 16 kHz. No timer waits on the UART.
      elapsed = (elapsed + 32) % festiveCycleMs;
      const uint8_t nextFace = festiveFace(elapsed);
      if (nextFace != currentFace) {
        setFace(nextFace);
        currentFace = nextFace;
      }
    } else if (now - lastBeat >= 360 && mean > 55 && mean * 5 > envelope * 7) {
      happy = !happy;
      setFace(panelTwoFace ? (happy ? 13 : 5) : (happy ? 5 : 1));
      lastBeat = now;
    }
    envelope = (7 * envelope + mean) / 8;
    ++blocks;
  }
  // Ramp to zero and drain the DMA queue before disabling the amplifier.
  for (size_t i = 0; i < blockSize; ++i) {
    int16_t sample = last * static_cast<int>(blockSize - i - 1) / static_cast<int>(blockSize);
    stereo[2*i] = stereo[2*i+1] = sample;
  }
  size_t written = 0;
  i2s_channel_write(amplifier.handle, stereo, sizeof(stereo), &written, 250);
  memset(stereo, 0, sizeof(stereo));
  for (int i = 0; i < 4; ++i) {
    i2s_channel_write(amplifier.handle, stereo, sizeof(stereo), &written, 250);
  }
  Serial.setTimeout(1000);
  setFace(strcmp(outcome, "OK MUSIC PAUSED") == 0 ? 2 : 1);
  Serial.println(outcome);
}

inline bool handle(const char *command, bool busy, void (*setFace)(uint8_t),
                   bool (*confirmFace)(uint8_t), bool (*pollWakeTouch)(),
                   void (*setMouth)(int), void (*requestFace)(uint8_t),
                   char (*takeConfirmation)(), bool (*getTouchPoint)(uint16_t *),
                   bool (*pauseMusic)(), bool panelTwoFace, void (*pulse)(),
                   void (*meter)(const int16_t *, size_t), void (*probeHud)(bool)) {
  if (strncmp(command, "AUDIO", 5) != 0 || (command[5] && command[5] != ' ')) {
    return false;
  }
  if (strcmp(command, "AUDIO STREAM") == 0) {
    if (busy) {
      Serial.println("ERR BUSY");
    } else {
      streamPcm(setFace, pollWakeTouch, requestFace, takeConfirmation, getTouchPoint, pulse, meter);
    }
    return true;
  }
  const bool festive = strncmp(command, "AUDIO MUSIC X ", 14) == 0;
  if (strcmp(command, "AUDIO MUSIC") == 0 || festive) {
    char *end = nullptr;
    const unsigned long elapsed = festive ? strtoul(command + 14, &end, 10) : 0;
    if (festive && (end == command + 14 || *end || elapsed >= festiveCycleMs || !panelTwoFace)) {
      Serial.println("ERR MUSIC VISUAL");
      return true;
    }
    if (busy) Serial.println("ERR BUSY");
    else if (Serial.baudRate() < 900000) Serial.println("ERR MUSIC BAUD");
    else playMusic(setFace, pauseMusic, panelTwoFace, pulse, probeHud, festive, elapsed);
    return true;
  }
  const bool conversation = strcmp(command, "AUDIO RECORD THINKING") == 0;
  const bool record = conversation || strcmp(command, "AUDIO RECORD") == 0;
  const bool echo = strncmp(command, "AUDIO ECHO ", 11) == 0;
  const bool lips = strncmp(command, "AUDIO LIPS ", 11) == 0;
  size_t length = recordSamples * sizeof(int16_t);
  if (!record) {
    if (!echo && !lips && strncmp(command, "AUDIO PLAY ", 11) != 0) {
      Serial.println("ERR INVALID_COMMAND");
      return true;
    }
    const char *digit = command + 11;
    length = 0;
    while (*digit >= '0' && *digit <= '9' && length <= maxSamples * 2) {
      length = length * 10 + (*digit++ - '0');
    }
    if (*digit || length < 2 || length > maxSamples * 2 || length % 2) {
      Serial.println("ERR AUDIO LENGTH");
      return true;
    }
  }
  if (busy) {
    Serial.println("ERR BUSY");
    return true;
  }
  if (!psramFound()) {
    Serial.println("ERR AUDIO NO_PSRAM");
    return true;
  }
  auto *pcm = static_cast<int16_t *>(heap_caps_malloc(length, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
  if (!pcm) {
    Serial.println("ERR AUDIO MEMORY");
    return true;
  }

  auto *bytes = reinterpret_cast<uint8_t *>(pcm);
  if (record) {
    if (confirmFace(2)) {
      Serial.println("OK AUDIO RECORDING");
      const esp_err_t result = capturePcm(pcm);
      setFace(result == ESP_OK && conversation ? 3 : 1);
      if (result == ESP_OK) {
        Serial.printf("OK AUDIO RECORD %u\r\n", static_cast<unsigned>(length));
        Serial.write(bytes, length);
        Serial.println("OK AUDIO DONE");
      } else {
        reportDriverError("MIC", result);
      }
    } else {
      setFace(1);
      Serial.println("ERR AUDIO LISTENING_UNCONFIRMED");
    }
  } else {
    Serial.printf("OK AUDIO RECEIVE %u\r\n", static_cast<unsigned>(length));
    size_t received = 0;
    const uint32_t started = millis();
    uint32_t lastData = started;
    while (received < length && millis() - started < 40000 && millis() - lastData < 2000) {
      const size_t chunk = Serial.read(bytes + received, min(length - received, size_t{1024}));
      if (chunk) {
        received += chunk;
        lastData = millis();
      } else {
        delay(1);
      }
    }
    if (received != length) {
      Serial.println("ERR AUDIO RX_TIMEOUT");
    } else if (echo) {
      Serial.printf("OK AUDIO ECHO %u\r\n", static_cast<unsigned>(length));
      Serial.write(bytes, length);
      Serial.println("OK AUDIO DONE");
    } else {
      Serial.println("OK AUDIO PLAYING");
      const esp_err_t result = playPcm(pcm, length / sizeof(int16_t), setFace,
                                      lips ? setMouth : nullptr, pulse);
      if (result == ESP_OK) {
        Serial.println("OK AUDIO DONE");
      } else {
        reportDriverError("AMP", result);
      }
    }
  }
  free(pcm);
  return true;
}

}  // namespace gota_audio
