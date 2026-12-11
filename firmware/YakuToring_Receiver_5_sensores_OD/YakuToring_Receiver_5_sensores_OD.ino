#include <Arduino.h>
#include <SPI.h>
#include <Wire.h>
#include <RadioLib.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <math.h>

// YAKUTORING - RECEIVER HELTEC WIFI LORA V4
// Compatible con Sender: YK,SEQ,TEMP,PH,EC,PRES,AMB,HUM,VPH,VEC,VOD
// OD se recibe como VOLTAJE (V), no como mg/L.

#define LORA_NSS   8
#define LORA_DIO1 14
#define LORA_RST  12
#define LORA_BUSY 13
#define LORA_SCK   9
#define LORA_MISO 11
#define LORA_MOSI 10

#define OLED_SDA  17
#define OLED_SCL  18
#define OLED_RST  21
#define OLED_VEXT 36

SX1262 radio = new Module(LORA_NSS, LORA_DIO1, LORA_RST, LORA_BUSY);
Adafruit_SSD1306 pantalla(128, 64, &Wire, -1);
bool oledOK = false;
uint32_t paquetesValidos = 0;

struct Lectura {
  String seq, temp, ph, ec, pres, amb, hum, vph, vec, vod;
};

bool parsearPaquete(const String& mensaje, Lectura& l) {
  // Exige exactamente 11 campos (incluido prefijo YK), sin perder campos NA.
  String campos[11];
  int inicio = 0;
  for (int i = 0; i < 10; i++) {
    int coma = mensaje.indexOf(',', inicio);
    if (coma < 0) return false;
    campos[i] = mensaje.substring(inicio, coma);
    inicio = coma + 1;
  }
  if (mensaje.indexOf(',', inicio) >= 0) return false;
  campos[10] = mensaje.substring(inicio);
  for (int i = 0; i < 11; i++) {
    campos[i].trim();
    if (campos[i].length() == 0) return false;
  }
  if (campos[0] != "YK") return false;
  for (int i = 1; i < 11; i++) {
    if (campos[i] == "NA") continue;
    // Evita convertir silenciosamente texto corrupto en 0.
    char* fin;
    double valor = strtod(campos[i].c_str(), &fin);
    if (fin == campos[i].c_str() || *fin != '\0' || !isfinite(valor)) return false;
  }
  l.seq = campos[1]; l.temp = campos[2]; l.ph = campos[3];
  l.ec = campos[4]; l.pres = campos[5]; l.amb = campos[6];
  l.hum = campos[7]; l.vph = campos[8]; l.vec = campos[9];
  l.vod = campos[10];
  return true;
}

void mostrarOLED(const Lectura& l) {
  if (!oledOK) return;
  pantalla.clearDisplay();
  pantalla.setTextColor(SSD1306_WHITE);
  pantalla.setTextSize(1);
  pantalla.setCursor(0, 0);
  pantalla.println("YAKUTORING RX");
  pantalla.print("SEQ: "); pantalla.println(l.seq);
  pantalla.print("Temp: "); pantalla.print(l.temp); pantalla.println(" C");
  pantalla.print("pH: "); pantalla.println(l.ph);
  pantalla.print("EC: "); pantalla.print(l.ec); pantalla.println(" mS");
  pantalla.print("OD V: "); pantalla.println(l.vod);
  pantalla.print("Recibidos: "); pantalla.println(paquetesValidos);
  pantalla.display();
}

void errorFatal(const char* etiqueta, int codigo) {
  Serial.print("# ERROR "); Serial.print(etiqueta);
  Serial.print(": "); Serial.println(codigo);
  while (true) delay(1000);
}

void setup() {
  Serial.begin(115200);
  delay(1500);

  pinMode(OLED_VEXT, OUTPUT);
  digitalWrite(OLED_VEXT, LOW);
  delay(100);
  pinMode(OLED_RST, OUTPUT);
  digitalWrite(OLED_RST, LOW);
  delay(20);
  digitalWrite(OLED_RST, HIGH);
  delay(100);
  Wire.begin(OLED_SDA, OLED_SCL);
  oledOK = pantalla.begin(SSD1306_SWITCHCAPVCC, 0x3C, false, false);
  if (!oledOK) Serial.println("# OLED no detectada; RX continua");

  SPI.begin(LORA_SCK, LORA_MISO, LORA_MOSI, LORA_NSS);
  radio.tcxoVoltage = 1.8;
  ConfigLoRa_t config;
  config.frequency = 915.0;
  int estado = radio.begin(config);
  if (estado != RADIOLIB_ERR_NONE) errorFatal("LoRa begin", estado);
  estado = radio.setSpreadingFactor(11);
  if (estado != RADIOLIB_ERR_NONE) errorFatal("SF", estado);
  estado = radio.setBandwidth(250.0);
  if (estado != RADIOLIB_ERR_NONE) errorFatal("BW", estado);
  estado = radio.setCodingRate(5);
  if (estado != RADIOLIB_ERR_NONE) errorFatal("CR", estado);
  Serial.println("# YAKUTORING RX listo - 915 MHz SF11 BW250 CR5");
  Serial.println("# Lineas YK,... son los datos crudos para Node.js");
}

void loop() {
  String mensaje;
  int estado = radio.receive(mensaje);
  if (estado == RADIOLIB_ERR_NONE) {
    Lectura l;
    if (!parsearPaquete(mensaje, l)) {
      Serial.println("# Paquete invalido o formato distinto");
      return;
    }
    paquetesValidos++;
    // IMPORTANTE: linea sin prefijos para facilitar el parser del backend.
    Serial.println(mensaje);
    Serial.print("# RX seq="); Serial.print(l.seq);
    Serial.print(" temp="); Serial.print(l.temp);
    Serial.print(" pH="); Serial.print(l.ph);
    Serial.print(" EC="); Serial.print(l.ec);
    Serial.print(" pres="); Serial.print(l.pres);
    Serial.print(" VOD="); Serial.print(l.vod);
    Serial.print("V RSSI="); Serial.print(radio.getRSSI());
    Serial.print("dBm SNR="); Serial.println(radio.getSNR());
    mostrarOLED(l);
  } else if (estado != RADIOLIB_ERR_RX_TIMEOUT &&
             estado != RADIOLIB_ERR_CRC_MISMATCH) {
    Serial.print("# Error RX: "); Serial.println(estado);
  }
}
