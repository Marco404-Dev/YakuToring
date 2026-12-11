#include <Arduino.h>
#include <cstdio>
#include <cstring>

constexpr int nextionRx = 18;
constexpr int nextionTx = 17;
constexpr unsigned long nextionBaud = 9600;
constexpr unsigned long uploadBaud = 115200;

HardwareSerial nextion(1);
char command[64];
size_t commandLength = 0;
uint8_t terminators = 0;
bool commandOverflow = false;
bool uploading = false;

void observeCommand(uint8_t byte) {
  if (uploading) {
    return;
  }
  if (byte == 0xff) {
    if (++terminators != 3) {
      return;
    }
    command[commandLength] = '\0';
    unsigned long fileSize = 0;
    unsigned long baud = 0;
    int baudEnd = 0;
    const char *arguments = nullptr;
    if (std::strncmp(command, "whmi-wri ", 9) == 0) {
      arguments = command + 9;
    } else if (std::strncmp(command, "whmi-wris ", 10) == 0) {
      arguments = command + 10;
    }
    if (!commandOverflow && arguments &&
        std::sscanf(arguments, "%lu,%lu%n", &fileSize, &baud, &baudEnd) == 2 &&
        fileSize > 0 && (baud == 57600 || baud == uploadBaud) &&
        arguments[baudEnd] == ',') {
      // Send the complete instruction at 9600 before receiving the upload ACK.
      nextion.flush();
      nextion.updateBaudRate(baud);
      uploading = true;
    }
    commandLength = 0;
    terminators = 0;
    commandOverflow = false;
    return;
  }
  terminators = 0;
  if (commandLength < sizeof(command) - 1) {
    command[commandLength++] = static_cast<char>(byte);
  } else {
    commandOverflow = true;
  }
}

template <typename Source, typename Destination>
void relay(Source &source, Destination &destination) {
  // Bound each pass so traffic in one direction cannot starve the other.
  for (size_t count = 0; count < 64; ++count) {
    if (!source.available() || !destination.availableForWrite()) {
      break;
    }
    const int byte = source.read();
    if (byte >= 0) {
      destination.write(static_cast<uint8_t>(byte));
    }
  }
}

void setup() {
#if !ARDUINO_USB_CDC_ON_BOOT
  // Buffer a full upload block on boards with a USB-to-UART converter.
  Serial.setRxBufferSize(8192);
#endif
  Serial.begin(uploadBaud);
  nextion.setRxBufferSize(4096);
  nextion.begin(nextionBaud, SERIAL_8N1, nextionRx, nextionTx);
}

void loop() {
  for (size_t count = 0; count < 64; ++count) {
    if (!Serial.available() || !nextion.availableForWrite()) {
      break;
    }
    const int byte = Serial.read();
    if (byte >= 0) {
      nextion.write(static_cast<uint8_t>(byte));
      observeCommand(static_cast<uint8_t>(byte));
    }
  }
  relay(nextion, Serial);
}
