#include <Arduino.h>
#include <cstring>

constexpr const char *states[] = {
  "STARTUP", "IDLE", "LISTENING", "THINKING", "SPEAKING",
  "HAPPY", "ALERT", "ERROR", "SLEEP"
};
constexpr size_t stateCount = sizeof(states) / sizeof(states[0]);
constexpr uint32_t timeoutMs = 550;
constexpr uint32_t queryIntervalMs = 75;

HardwareSerial nextion(1);
char command[32];
size_t commandLength = 0;
bool discardLine = false;
bool carriageReturn = false;

enum class Request { None, State, Status };
Request request = Request::None;
uint8_t expectedState = 0;
uint32_t requestStarted = 0;
uint32_t lastQuery = 0;
bool sawOtherState = false;
bool awaitingReply = false;
uint8_t frame[8];
size_t frameLength = 0;
uint8_t terminators = 0;

void sendNextion(const char *commandText) {
  constexpr uint8_t end[] = {0xff, 0xff, 0xff};
  nextion.print(commandText);
  nextion.write(end, sizeof(end));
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
  if (strcmp(command, "HELLO") == 0) {
    Serial.println("READY");
    return;
  }
  if (strcmp(command, "PING") == 0) {
    Serial.println("PONG");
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
    char assignment[] = "sys0=0";
    assignment[5] += expectedState;
    sendNextion(assignment);
  }
  sendNextion("get sys1");
}

void readHost() {
  for (size_t count = 0; count < 64 && Serial.available(); ++count) {
    const int byte = Serial.read();
    if (byte == '\n') {
      handleLine();
      commandLength = 0;
      discardLine = false;
      carriageReturn = false;
    } else if (!discardLine) {
      if (!carriageReturn && byte == '\r') {
        carriageReturn = true;
      } else if (carriageReturn || byte < 32 || byte > 126 ||
                 commandLength == sizeof(command) - 1) {
        discardLine = true;
      } else {
        command[commandLength++] = static_cast<char>(byte);
      }
    }
  }
}

void handleState(uint32_t id) {
  if (request == Request::None || !awaitingReply || id >= stateCount) {
    return;
  }
  awaitingReply = false;
  if (request == Request::State && id != expectedState) {
    sawOtherState = true;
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
    // A numeric frame always has four payload bytes before its terminator.
    const bool numericPayload = frame[0] == 0x71 && frameLength < 5;
    if (frameLength <= sizeof(frame)) {
      ++frameLength;
    }
    terminators = byte == 0xff && !numericPayload ? terminators + 1 : 0;
    if (terminators == 3) {
      if (frameLength == sizeof(frame) && frame[0] == 0x71) {
        uint32_t id = 0;
        for (size_t index = 0; index < 4; ++index) {
          id |= static_cast<uint32_t>(frame[index + 1]) << (8 * index);
        }
        handleState(id);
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
    Serial.print(sawOtherState ? "ERR NEXTION_MISMATCH" : "ERR NEXTION_TIMEOUT");
    if (request == Request::State) {
      Serial.print(" SENT ");
      Serial.print(states[expectedState]);
    }
    Serial.println();
    request = Request::None;
    frameLength = 0;
    terminators = 0;
  } else if (!awaitingReply && now - lastQuery >= queryIntervalMs) {
    lastQuery = now;
    awaitingReply = true;
    sendNextion("get sys1");
  }
}

void setup() {
  Serial.begin(115200);
  nextion.begin(9600, SERIAL_8N1, 18, 17);
  Serial.println("READY");
}

void loop() {
  readNextion();
  checkRequest();
  readHost();
}
