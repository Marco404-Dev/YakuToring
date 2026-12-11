#include <Arduino.h>
#include <cstring>
#include "Audio.h"

constexpr const char *states[] = {
  "STARTUP", "IDLE", "LISTENING", "THINKING", "SPEAKING",
  "HAPPY", "ALERT", "ERROR", "SLEEP", "PELOTA", "BURBUJAS", "PLANTA", "SUENO"
};
constexpr size_t stateCount = sizeof(states) / sizeof(states[0]);
constexpr uint32_t timeoutMs = 550;
constexpr uint32_t queryIntervalMs = 75;

HardwareSerial nextion(1);
char command[64];
size_t commandLength = 0;
bool discardLine = false;
bool carriageReturn = false;

enum class Request { None, State, Status, ConfirmAudio, Stream, Visual, Hud, HudRead };
Request request = Request::None;
uint8_t expectedState = 0;
uint32_t requestStarted = 0;
uint32_t lastQuery = 0;
bool sawOtherState = false;
bool awaitingReply = false;
bool audioFaceConfirmed = false;
uint8_t frame[9];
size_t frameLength = 0;
uint8_t terminators = 0;
bool touchPending = false;
bool resting = false;
bool mouthOverride = false;
int brightness = -1;
uint32_t lastTouch = 0;
char streamConfirmation = 0;
bool advancedPanel = false;
bool panelTwoFace = false;
char faceStyle = 'B';
uint16_t touchPoint[2] = {};
bool hud = false;
bool musicActive = false;
uint8_t hudFlow = 0;
uint8_t hudFace = 0;
uint32_t lastHudPulse = 0;

constexpr int hudVersion = 202;
const char *hudQuery = nullptr;

void sendNextion(const char *commandText) {
  constexpr uint8_t end[] = {0xff, 0xff, 0xff};
  nextion.print(commandText);
  nextion.write(end, sizeof(end));
}

void hudValue(const char *name, unsigned value) {
  char line[32];
  snprintf(line, sizeof(line), "%s=%u", name, value);
  sendNextion(line);
}

void hudPulse() {
  if (hud && millis() - lastHudPulse >= 400) {
    lastHudPulse = millis();
    hudValue("hudttl", 35);
  }
}

void hudMeter(const int16_t *pcm, size_t length) {
  static uint32_t lastMeter = 0;
  if (!hud || hudFace != 2 || millis() - lastMeter < 100) return;
  lastMeter = millis();
  uint64_t energy = 0;
  for (size_t i = 0; i < length; ++i) {
    const int32_t sample = pcm[i];
    energy += sample * sample;
  }
  const float rms = sqrtf(static_cast<float>(energy) / length);
  hudValue("hudlevel", min(18U, static_cast<unsigned>(sqrtf(rms) * 0.38f)));
}

void applyBrightness() {
  if (brightness < 0) {
    sendNextion(resting ? "dim=dims/2" : "dim=dims");
  } else {
    char line[12];
    snprintf(line, sizeof(line), "dim=%d", resting ? brightness / 2 : brightness);
    sendNextion(line);
  }
}

void updateHud(uint8_t id) {
  if (hud) {
    hudFace = id;
    hudValue("hudmode", musicActive ? 6 : id == 4 ? 4 : hudFlow ? min(hudFlow, uint8_t{3}) :
             id == 2 ? 2 : id == 3 ? 3 : id == 8 || id == 12 ? 7 :
             (id >= 9 && id <= 11) || id == 13 ? 5 : 1);
  }
}

void setFace(uint8_t id) {
  if (hudFace == 4 && id == 1 && hudFlow >= 2) {
    hudFlow = hudFlow == 4 ? 1 : 2;
  }
  updateHud(id);
  if (hud && id == 2) hudValue("hudlevel", 0);
  const bool sleepFace = id == 8 || id == 12;
  if (sleepFace != resting) {
    resting = sleepFace;
    applyBrightness();
  }
  char assignment[12];
  snprintf(assignment, sizeof(assignment), "sys0=%u", id);
  sendNextion(assignment);
}

void setMouth(int level) {
  if (level < 0) {
    if (hud) hudValue("hudmouth", 0);
    sendNextion("tm0.en=1");
    mouthOverride = false;
    return;
  }
  if (!mouthOverride) {
    if (hud) hudValue("hudmouth", 1);
    else sendNextion("tm0.en=0");
    sendNextion("sys1=4");
    mouthOverride = true;
    if (panelTwoFace) sendNextion("p0.pic=62");
  }
  if (panelTwoFace) {
    constexpr uint16_t shapes[3][5] = {
      {62,62,62,62,62}, {415,416,417,418,419}, {420,421,422,423,424}
    };
    char region[36];
    snprintf(region, sizeof(region), "picq 218,172,44,26,%u", shapes[faceStyle-'A'][level]);
    sendNextion(region);
    return;
  }
  constexpr const char *poses[] = {"p0.pic=30", "p0.pic=31", "p0.pic=27",
                                   "p0.pic=32", "p0.pic=28"};
  sendNextion(poses[level]);
}

void readNextion();
void checkRequest();

bool pollWakeTouch() {
  readNextion();
  checkRequest();
  const bool pressed = touchPending;
  touchPending = false;
  return pressed;
}

void requestStreamFace(uint8_t id) {
  if (id >= stateCount || (id > 8 && !advancedPanel)) {
    streamConfirmation = '!';
    return;
  }
  request = Request::Stream;
  expectedState = id;
  requestStarted = lastQuery = millis();
  awaitingReply = true;
  sawOtherState = false;
  setFace(id);
  if (hud && !hudFlow && id == 3) hudValue("hudmode", 1);
  sendNextion("get sys1");
}

char takeStreamConfirmation() {
  const char result = streamConfirmation;
  streamConfirmation = 0;
  return result;
}

bool getTouchPoint(uint16_t *point) {
  if (!advancedPanel) return false;
  point[0] = touchPoint[0];
  point[1] = touchPoint[1];
  return true;
}

bool pollMusicPause() {
  if (!pollWakeTouch()) return false;
  return !advancedPanel || (touchPoint[0] >= 420 && touchPoint[0] < 480 && touchPoint[1] < 55);
}

bool confirmAudioFace(uint8_t id) {
  request = Request::ConfirmAudio;
  expectedState = id;
  requestStarted = lastQuery = millis();
  sawOtherState = audioFaceConfirmed = false;
  awaitingReply = true;
  setFace(id);
  sendNextion("get sys1");
  while (request != Request::None) {
    readNextion();
    checkRequest();
    delay(1);
  }
  return audioFaceConfirmed;
}

void requestHudValue(const char *query) {
  if (!hud || request != Request::None) {
    Serial.println("ERR HUD_UNAVAILABLE");
    return;
  }
  hudQuery = query;
  request = Request::HudRead;
  requestStarted = lastQuery = millis();
  awaitingReply = true;
  sawOtherState = false;
  sendNextion(hudQuery);
}

void probeMusicHud(bool visual) {
  requestHudValue(visual ? "get sys1" : "get hudstate");
  while (request == Request::HudRead) {
    readNextion();
    checkRequest();
    delay(1);
  }
}

void handleLine() {
  if (discardLine) {
    Serial.println("ERR INVALID_COMMAND");
    return;
  }
  if (commandLength == 0) {
    return;
  }
  command[commandLength] = '\0';
  const bool streaming = strcmp(command, "AUDIO STREAM") == 0;
  const bool music = strcmp(command, "AUDIO MUSIC") == 0 || strncmp(command, "AUDIO MUSIC X ", 14) == 0;
  if (strcmp(command, "HUD ON") == 0) {
    if (request != Request::None) {
      Serial.println("ERR BUSY");
      return;
    }
    request = Request::Hud;
    requestStarted = lastQuery = millis();
    awaitingReply = true;
    sawOtherState = false;
    sendNextion("get hudver");
    return;
  }
  if (hud && (strcmp(command, "HUD STATE") == 0 || strcmp(command, "HUD LEVEL") == 0)) {
    requestHudValue(command[4] == 'S' ? "get hudstate" : "get hudwave");
    return;
  }
  if (hud && strncmp(command, "HUD FLOW ", 9) == 0 && commandLength == 10 &&
      command[9] >= '0' && command[9] <= '4') {
    hudFlow = command[9] - '0';
    updateHud(hudFace);
    Serial.println("OK HUD FLOW");
    return;
  }
  if (hud && strncmp(command, "TITLE ", 6) == 0) {
    char line[80];
    const char *title = command + 6;
    if (strlen(title) > 45 || strpbrk(title, "\"\\")) {
      Serial.println("ERR INVALID_COMMAND");
      return;
    }
    snprintf(line, sizeof(line), "t0.txt=\"%s\"", title);
    sendNextion(line);
    hudValue("hudtitle", 1);
    Serial.println("OK TITLE");
    return;
  }
  if ((streaming || music) && request == Request::None) {
    readNextion();
    touchPending = false;
    sendNextion("sendxy=1");
  }
  musicActive = music;
  if (gota_audio::handle(command, request != Request::None, setFace, confirmAudioFace,
                         pollWakeTouch, setMouth, requestStreamFace, takeStreamConfirmation,
                         getTouchPoint, pollMusicPause, panelTwoFace, hudPulse, hudMeter,
                         hud ? probeMusicHud : nullptr)) {
    musicActive = false;
    if (hud && music) {
      if (hudFace == 2 && hudFlow) hudFlow = 2;
      updateHud(hudFace);
    }
    if (streaming || music) {
      sendNextion("sendxy=0");
      if (request == Request::Stream) request = Request::None;
      streamConfirmation = 0;
    }
    return;
  }
  if (strcmp(command, "HELLO") == 0) {
    Serial.println("READY");
    return;
  }
  if (strcmp(command, "PING") == 0) {
    Serial.println("PONG");
    return;
  }
  if (strcmp(command, "CAPS") == 0) {
    Serial.println("OK CAPS BEHAVIOR4");
    return;
  }
  if (strcmp(command, "MUSIC CAPS") == 0) {
    Serial.println(panelTwoFace ? "OK MUSIC FESTIVE" : "OK MUSIC STANDARD");
    return;
  }
  if (strcmp(command, "PANEL 3") == 0 || strcmp(command, "PANEL 2") == 0 ||
      strcmp(command, "PANEL 1") == 0) {
    advancedPanel = command[6] != '1';
    panelTwoFace = command[6] == '3';
    Serial.printf("OK PANEL %c\r\n", command[6]);
    return;
  }
  if (panelTwoFace && strncmp(command, "FACE ", 5) == 0 &&
      commandLength == 6 && command[5] >= 'A' && command[5] <= 'C') {
    faceStyle = command[5];
    Serial.println("OK FACE");
    return;
  }
  if (panelTwoFace && strncmp(command,"VISUAL ",7) == 0 && request == Request::None) {
    char *end = nullptr;
    const long id = strtol(command + 7, &end, 10);
    if (*end || end == command + 7 || id < 0 || id > 70) {
      Serial.println("ERR INVALID_COMMAND");
      return;
    }
    request = Request::Visual;
    expectedState = id;
    requestStarted = lastQuery = millis();
    awaitingReply = true;
    sawOtherState = false;
    setFace(id);
    sendNextion("get sys1");
    return;
  }
  if (strncmp(command, "BRIGHT ", 7) == 0) {
    char *end = nullptr;
    const long value = strtol(command + 7, &end, 10);
    if (*end || value < 20 || value > 100) {
      Serial.println("ERR INVALID_COMMAND");
      return;
    }
    brightness = value;
    applyBrightness();
    Serial.println("OK BRIGHT");
    return;
  }
  if (strncmp(command, "BAUD ", 5) == 0) {
    if (request != Request::None) {
      Serial.println("ERR BUSY");
      return;
    }
    const char *rate = command + 5;
    if (strcmp(rate, "115200") && strcmp(rate, "230400") &&
        strcmp(rate, "460800") && strcmp(rate, "921600")) {
      Serial.println("ERR INVALID_COMMAND");
      return;
    }
    Serial.printf("OK BAUD %s\r\n", rate);
    Serial.flush();
    Serial.updateBaudRate(strtoul(rate, nullptr, 10));
    return;
  }
  const bool status = strcmp(command, "STATUS") == 0;
  size_t id = 0;
  if (!status) {
    if (strncmp(command, "STATE ", 6) != 0 || commandLength == 6 ||
        strchr(command + 6, ' ')) {
      Serial.println("ERR INVALID_COMMAND");
      return;
    }
    while (id < stateCount && strcmp(command + 6, states[id]) != 0) {
      ++id;
    }
    if (id == stateCount) {
      Serial.println("ERR UNKNOWN_STATE");
      return;
    }
    if (id > 8 && !advancedPanel) {
      Serial.println("ERR PANEL_VERSION");
      return;
    }
  }
  if (request != Request::None) {
    Serial.println("ERR BUSY");
    return;
  }
  request = status ? Request::Status : Request::State;
  expectedState = id;
  requestStarted = lastQuery = millis();
  sawOtherState = false;
  awaitingReply = true;
  if (!status) {
    setFace(expectedState);
  }
  sendNextion("get sys1");
}

void readHost() {
  for (size_t count = 0; count < 64 && Serial.available(); ++count) {
    const int byte = Serial.read();
    if (byte == 0x1e && hud) {
      hudPulse();
      continue;
    }
    if (byte == '\n') {
      handleLine();
      commandLength = 0;
      discardLine = false;
      carriageReturn = false;
    } else if (!discardLine) {
      if (!carriageReturn && byte == '\r') {
        carriageReturn = true;
      } else if (carriageReturn || byte < 32 || byte == 127 || byte == 255 ||
                 (byte > 126 && !(hud && byte >= 160 && commandLength >= 6 &&
                                 memcmp(command, "TITLE ", 6) == 0)) ||
                 commandLength == sizeof(command) - 1) {
        discardLine = true;
      } else {
        command[commandLength++] = static_cast<char>(byte);
      }
    }
  }
}

void handleState(uint32_t id) {
  if (request == Request::HudRead && awaitingReply) {
    request = Request::None;
    Serial.printf("OK HUD VALUE %ld\r\n", static_cast<long>(static_cast<int32_t>(id)));
    return;
  }
  if (request == Request::Hud && id == hudVersion) {
    request = Request::None;
    hud = true;
    hudFlow = 0;
    lastHudPulse = millis() - 400;
    hudPulse();
    Serial.println("OK HUD");
    return;
  }
  if (request == Request::None || !awaitingReply || (id >= stateCount && request != Request::Visual)) {
    return;
  }
  awaitingReply = false;
  if (request != Request::Status && id != expectedState) {
    sawOtherState = true;
    return;
  }
  if (request == Request::ConfirmAudio) {
    audioFaceConfirmed = true;
    request = Request::None;
    return;
  }
  if (request == Request::Stream) {
    streamConfirmation = id < 10 ? '0' + id : 'A' + id - 10;
    request = Request::None;
    return;
  }
  if (request == Request::Visual) {
    Serial.printf("OK VISUAL %u CONFIRMED\r\n", static_cast<unsigned>(id));
    request = Request::None;
    return;
  }
  Serial.print(request == Request::Status ? "OK STATUS " : "OK STATE ");
  Serial.print(states[id]);
  Serial.println(" CONFIRMED");
  request = Request::None;
}

void readNextion() {
  for (size_t count = 0; count < 64 && nextion.available(); ++count) {
    const uint8_t byte = nextion.read();
    if (frameLength < sizeof(frame)) {
      frame[frameLength] = byte;
    }
    // Fixed-length payloads may contain 0xff as coordinate or numeric data.
    const bool fixedPayload = (frame[0] == 0x71 && frameLength < 5) ||
                              (frame[0] == 0x67 && frameLength < 6);
    if (frameLength <= sizeof(frame)) {
      ++frameLength;
    }
    terminators = byte == 0xff && !fixedPayload ? terminators + 1 : 0;
    if (terminators == 3) {
      if (frameLength == 8 && frame[0] == 0x71) {
        uint32_t id = 0;
        for (size_t index = 0; index < 4; ++index) {
          id |= static_cast<uint32_t>(frame[index + 1]) << (8 * index);
        }
        handleState(id);
      } else if (frameLength == 9 && frame[0] == 0x67 && frame[5] == 0) {
        const uint32_t now = millis();
        if (now - lastTouch >= 160) {
          touchPoint[0] = (static_cast<uint16_t>(frame[1]) << 8) | frame[2];
          touchPoint[1] = (static_cast<uint16_t>(frame[3]) << 8) | frame[4];
          touchPending = true;
          lastTouch = now;
        }
      }
      frameLength = 0;
      terminators = 0;
    }
  }
}

void checkRequest() {
  if (request == Request::None) {
    return;
  }
  const uint32_t now = millis();
  if (now - requestStarted >= timeoutMs) {
    if (request == Request::Hud) {
      Serial.println("ERR HUD_UNAVAILABLE");
    } else if (request == Request::Stream) {
      streamConfirmation = '!';
    } else if (request != Request::ConfirmAudio) {
      Serial.print(sawOtherState ? "ERR NEXTION_MISMATCH" : "ERR NEXTION_TIMEOUT");
      if (request == Request::State) {
        Serial.print(" SENT ");
        Serial.print(states[expectedState]);
      }
      Serial.println();
    }
    request = Request::None;
    frameLength = 0;
    terminators = 0;
  } else if ((!awaitingReply && now - lastQuery >= queryIntervalMs) ||
             now - lastQuery >= 2 * queryIntervalMs) {
    lastQuery = now;
    awaitingReply = true;
    sendNextion(request == Request::Hud ? "get hudver" :
                request == Request::HudRead ? hudQuery : "get sys1");
  }
}

void setup() {
  Serial.setRxBufferSize(8192);
  Serial.begin(115200);
  nextion.begin(9600, SERIAL_8N1, 18, 17);
  sendNextion("tm0.en=1");
  Serial.println("READY");
}

void loop() {
  readNextion();
  checkRequest();
  readHost();
}
