#include <Arduino.h>
#include <SPI.h>
#include <Wire.h>
#include <RadioLib.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_BME280.h>
#include <Adafruit_BMP280.h>

#include "OneWireNg_CurrentPlatform.h"
#include "drivers/DSTherm.h"
#include "utils/Placeholder.h"

#include <new>
#include <math.h>

// ========================================
// YAKUTORING - SENDER 5 SENSORES (OD TEMPORAL)
// HELTEC WIFI LORA V4
// CONDUCTIVIDAD EN mS/cm
// ========================================

// PINES SENSORES
#define PH_PIN       4
#define TDS_PIN      5
#define TEMP_AGUA    6
#define OD_PIN       1  // Salida analogica del modulo OD
#define BME_SDA     47
#define BME_SCL     48

// OLED
#define OLED_SDA    17
#define OLED_SCL    18
#define OLED_RST    21
#define OLED_VEXT   36

// LORA SX1262
#define LORA_NSS     8
#define LORA_DIO1   14
#define LORA_RST    12
#define LORA_BUSY   13
#define LORA_SCK     9
#define LORA_MISO   11
#define LORA_MOSI   10

// CONFIGURACION
const unsigned long INTERVALO = 5000;
const int NUM_MUESTRAS = 30;

// CALIBRACION PH - 3 BUFFERS
const float MV_PH4  = 3014.60f;
const float MV_PH7  = 2512.54f;
const float MV_PH10 = 1997.39f;

// CALIBRACION PROVISIONAL CONDUCTIVIDAD
// REFERENCIA: 1413 uS/cm
const float FACTOR_CALIBRACION_EC = 9.576f;

// FACTOR ORIGINAL TDS
const float FACTOR_TDS = 0.5f;

// OBJETOS
static Placeholder<OneWireNg_CurrentPlatform> ow;

TwoWire I2CSensor = TwoWire(1);

Adafruit_BME280 bme;
Adafruit_BMP280 bmp(&I2CSensor);

Adafruit_SSD1306 pantalla(
  128, 64, &Wire, -1
);

SX1262 radio = new Module(
  LORA_NSS,
  LORA_DIO1,
  LORA_RST,
  LORA_BUSY
);

// VARIABLES
bool sensorPresionOK = false;
bool esBME = false;

uint32_t secuencia = 0;

float tempAgua = NAN;
float phAgua = NAN;
float conductividadAgua = NAN;
float presion = NAN;

float tempAmbiente = NAN;
float humedad = NAN;
float voltajePH = NAN;
float voltajeTDS = NAN;
float voltajeOD = NAN; // V, no equivale a mg/L

// ========================================
// FORMATO DE NUMEROS
// ========================================

String formato(float valor, int decimales) {

  if (!isfinite(valor)) {
    return "NA";
  }

  return String(valor, decimales);
}

// ========================================
// IDENTIFICAR BME280 / BMP280
// ========================================

uint8_t leerID(uint8_t direccion) {

  I2CSensor.beginTransmission(direccion);
  I2CSensor.write(0xD0);

  if (I2CSensor.endTransmission(false) != 0) {
    return 0;
  }

  if (I2CSensor.requestFrom(
    direccion, (uint8_t)1
  ) != 1) {
    return 0;
  }

  return I2CSensor.read();
}

void iniciarPresion() {

  uint8_t direccion = 0x76;
  uint8_t id = leerID(direccion);

  if (id != 0x60 && id != 0x58) {
    direccion = 0x77;
    id = leerID(direccion);
  }

  sensorPresionOK = false;

  if (id == 0x60) {

    esBME = true;
    sensorPresionOK =
      bme.begin(direccion, &I2CSensor);

  } else if (id == 0x58) {

    esBME = false;
    sensorPresionOK =
      bmp.begin(direccion, 0x58);
  }

  if (sensorPresionOK) {

    Serial.println(
      esBME ? "BME280 detectado"
            : "BMP280 detectado"
    );

  } else {

    Serial.println(
      "Sensor de presion no detectado"
    );
  }
}

// ========================================
// TEMPERATURA DEL AGUA - DS18B20
// ========================================

float leerTemperaturaAgua() {

  DSTherm drv(ow);

  drv.convertTempAll(
    DSTherm::MAX_CONV_TIME,
    false
  );

  Placeholder<DSTherm::Scratchpad> scrpd;

  for (const auto& id : *ow) {

    if (DSTherm::getFamilyName(id) == NULL) {
      continue;
    }

    if (drv.readScratchpad(id, scrpd)
        == OneWireNg::EC_SUCCESS) {

      float temperatura =
        (float)scrpd->getTemp2() / 16.0f;

      if (isfinite(temperatura) &&
          temperatura >= -55.0f &&
          temperatura <= 125.0f &&
          temperatura != 85.0f) {

        return temperatura;
      }
    }
  }

  return NAN;
}

// ========================================
// PH - 30 MUESTRAS FILTRADAS
// ========================================

float leerMilivoltiosPH() {

  uint32_t muestras[NUM_MUESTRAS];

  for (int i = 0; i < NUM_MUESTRAS; i++) {
    muestras[i] = analogReadMilliVolts(PH_PIN);
    delay(30);
  }

  for (int i = 0; i < NUM_MUESTRAS - 1; i++) {

    for (int j = i + 1; j < NUM_MUESTRAS; j++) {

      if (muestras[j] < muestras[i]) {

        uint32_t aux = muestras[i];
        muestras[i] = muestras[j];
        muestras[j] = aux;
      }
    }
  }

  // DESCARTAR 5 MENORES Y 5 MAYORES
  uint32_t suma = 0;

  for (int i = 5; i < NUM_MUESTRAS - 5; i++) {
    suma += muestras[i];
  }

  return suma / float(NUM_MUESTRAS - 10);
}

// ========================================
// PH - CALIBRACION DE TRES PUNTOS
// ========================================

float calcularPH(float milivoltios) {

  const float promedioMV =
    (MV_PH4 + MV_PH7 + MV_PH10) / 3.0f;

  const float promedioPH = 7.0f;

  float numerador =
    (MV_PH4 - promedioMV) * (4.0f - promedioPH) +
    (MV_PH7 - promedioMV) * (7.0f - promedioPH) +
    (MV_PH10 - promedioMV) * (10.0f - promedioPH);

  float denominador =
    pow(MV_PH4 - promedioMV, 2) +
    pow(MV_PH7 - promedioMV, 2) +
    pow(MV_PH10 - promedioMV, 2);

  if (denominador == 0) {
    return NAN;
  }

  float pendiente = numerador / denominador;

  float intercepto =
    promedioPH - pendiente * promedioMV;

  float ph =
    pendiente * milivoltios + intercepto;

  if (!isfinite(ph) || ph < 0 || ph > 14) {
    return NAN;
  }

  return ph;
}

// ========================================
// VOLTAJE DEL SENSOR TDS
// ========================================

float leerVoltajeTDS() {

  const int MUESTRAS = 20;

  uint32_t sumaMV = 0;

  for (int i = 0; i < MUESTRAS; i++) {
    sumaMV += analogReadMilliVolts(TDS_PIN);
    delay(10);
  }

  return sumaMV / (float)MUESTRAS / 1000.0f;
}

// ========================================
// CONDUCTIVIDAD ELECTRICA EN mS/cm
// ========================================

float calcularConductividad(
  float voltaje,
  float temperatura
) {

  if (!isfinite(voltaje) ||
      voltaje < 0 ||
      voltaje > 3.3f) {

    return NAN;
  }

  // SI EL SENSOR DE TEMPERATURA
  // ESTA DESCONECTADO, ASUMIR 25 C
  if (!isfinite(temperatura)) {
    temperatura = 25.0f;
  }

  // COMPENSACION DE TEMPERATURA
  float coeficiente =
    1.0f + 0.02f * (temperatura - 25.0f);

  if (coeficiente <= 0) {
    return NAN;
  }

  float v = voltaje / coeficiente;

  // POLINOMIO ORIGINAL
  float polinomio =
    133.42f * v * v * v -
    255.86f * v * v +
    857.39f * v;

  // TDS ESTIMADO
  float tdsEstimado =
    polinomio * FACTOR_TDS;

  // CONDUCTIVIDAD SIN CALIBRAR
  float ecSinCalibrar =
    tdsEstimado / FACTOR_TDS;

  // APLICAR CALIBRACION PROVISIONAL
  float ecCalibrada =
    ecSinCalibrar * FACTOR_CALIBRACION_EC;

  if (!isfinite(ecCalibrada)) {
    return NAN;
  }

  // CONVERSION FINAL:
  // uS/cm -> mS/cm
  float ec_mS =
    max(0.0f, ecCalibrada) / 1000.0f;

  return ec_mS;
}

// ========================================
// OD PRESTADO: SOLO VOLTAJE ANALOGICO
// ========================================
float leerVoltajeOD() {
  const int MUESTRAS_OD = 30;
  uint32_t sumaMV = 0;
  for (int i = 0; i < MUESTRAS_OD; i++) {
    sumaMV += analogReadMilliVolts(OD_PIN);
    delay(10);
  }
  float voltios = sumaMV / float(MUESTRAS_OD) / 1000.0f;
  if (!isfinite(voltios) || voltios < 0.0f || voltios > 3.3f) {
    return NAN;
  }
  return voltios;
}

// ========================================
// LEER TODOS LOS SENSORES
// ========================================

void leerSensores() {

  // TEMPERATURA
  tempAgua = leerTemperaturaAgua();

  // PH
  float mvPH = leerMilivoltiosPH();

  voltajePH = mvPH / 1000.0f;
  phAgua = calcularPH(mvPH);

  if (voltajePH < 0 || voltajePH > 3.3f) {
    phAgua = NAN;
  }

  // CONDUCTIVIDAD
  voltajeTDS = leerVoltajeTDS();

  conductividadAgua =
    calcularConductividad(
      voltajeTDS,
      tempAgua
    );

  // OD: se conserva el voltaje sin calcular mg/L
  voltajeOD = leerVoltajeOD();

  // PRESION ATMOSFERICA
  if (sensorPresionOK) {

    if (esBME) {

      presion =
        bme.readPressure() / 100.0f;

      tempAmbiente =
        bme.readTemperature();

      humedad =
        bme.readHumidity();

    } else {

      presion =
        bmp.readPressure() / 100.0f;

      tempAmbiente =
        bmp.readTemperature();

      humedad = NAN;
    }

  } else {

    presion = NAN;
    tempAmbiente = NAN;
    humedad = NAN;
  }
}

// ========================================
// OLED - CUATRO PARAMETROS
// ========================================

void mostrarOLED() {

  pantalla.clearDisplay();
  pantalla.setTextColor(SSD1306_WHITE);
  pantalla.setTextSize(1);

  pantalla.setCursor(0, 0);
  pantalla.println("YAKUTORING TX");

  pantalla.setCursor(0, 14);
  pantalla.print("Temp: ");
  pantalla.print(formato(tempAgua, 2));
  pantalla.println(" C");

  pantalla.setCursor(0, 27);
  pantalla.print("pH: ");
  pantalla.println(formato(phAgua, 2));

  pantalla.setCursor(0, 40);
  pantalla.print("EC: ");
  pantalla.print(formato(conductividadAgua, 3));
  pantalla.println(" mS/cm");

  pantalla.setCursor(0, 53);
  pantalla.print("Pres: ");
  pantalla.print(formato(presion, 1));
  pantalla.println(" hPa");

  pantalla.display();
}

// ========================================
// SETUP
// ========================================

void setup() {

  Serial.begin(115200);
  delay(1000);

  // ADC
  analogReadResolution(12);

  analogSetPinAttenuation(
    PH_PIN,
    ADC_11db
  );

  analogSetPinAttenuation(
    TDS_PIN,
    ADC_11db
  );

  // ADC del sensor OD prestado
  analogSetPinAttenuation(OD_PIN, ADC_11db);

  // SENSOR TEMPERATURA
  new (&ow) OneWireNg_CurrentPlatform(
    TEMP_AGUA,
    false
  );

  // OLED
  pinMode(OLED_VEXT, OUTPUT);
  digitalWrite(OLED_VEXT, LOW);
  delay(100);

  pinMode(OLED_RST, OUTPUT);
  digitalWrite(OLED_RST, LOW);
  delay(20);
  digitalWrite(OLED_RST, HIGH);
  delay(100);

  Wire.begin(OLED_SDA, OLED_SCL);

  if (!pantalla.begin(
    SSD1306_SWITCHCAPVCC,
    0x3C,
    false,
    false
  )) {

    Serial.println("ERROR OLED");
    while (true) delay(1000);
  }

  // SENSOR DE PRESION
  I2CSensor.begin(BME_SDA, BME_SCL);
  I2CSensor.setClock(100000);

  iniciarPresion();

  // LORA
  SPI.begin(
    LORA_SCK,
    LORA_MISO,
    LORA_MOSI,
    LORA_NSS
  );

  radio.tcxoVoltage = 1.8;

  ConfigLoRa_t config;
  config.frequency = 915.0;

  int state = radio.begin(config);

  if (state != RADIOLIB_ERR_NONE) {

    Serial.print("Error LoRa: ");
    Serial.println(state);
    while (true) delay(1000);
  }

  state = radio.setSpreadingFactor(11);

  if (state != RADIOLIB_ERR_NONE) {
    Serial.print("Error SF: ");
    Serial.println(state);
    while (true) delay(1000);
  }

  state = radio.setBandwidth(250.0);

  if (state != RADIOLIB_ERR_NONE) {
    Serial.print("Error BW: ");
    Serial.println(state);
    while (true) delay(1000);
  }

  state = radio.setCodingRate(5);

  if (state != RADIOLIB_ERR_NONE) {
    Serial.print("Error CR: ");
    Serial.println(state);
    while (true) delay(1000);
  }

  Serial.println("======================");
  Serial.println("YAKUTORING SENDER");
  Serial.println("EC en mS/cm");
  Serial.println("Factor provisional: 9.576");
  Serial.println("915 MHz - SF11 - BW250");
  Serial.println("======================");
}

// ========================================
// LOOP
// ========================================

void loop() {

  leerSensores();

  secuencia++;

  mostrarOLED();

  // FORMATO LORA:
  // YK,SEQ,TEMP,PH,EC,PRES,AMB,HUM,VPH,VEC,VOD
  // EC AHORA EN mS/cm

  String mensaje =
    String("YK,") +
    String(secuencia) + "," +
    formato(tempAgua, 2) + "," +
    formato(phAgua, 2) + "," +
    formato(conductividadAgua, 3) + "," +
    formato(presion, 2) + "," +
    formato(tempAmbiente, 2) + "," +
    formato(humedad, 2) + "," +
    formato(voltajePH, 3) + "," +
    formato(voltajeTDS, 3) + "," +
    formato(voltajeOD, 3);

  Serial.println("-------------------------");

  Serial.print("Paquete: ");
  Serial.println(secuencia);

  Serial.print("Temperatura agua: ");
  Serial.print(formato(tempAgua, 2));
  Serial.println(" C");

  Serial.print("pH calculado: ");
  Serial.println(formato(phAgua, 2));

  Serial.print("Conductividad ajustada: ");
  Serial.print(formato(conductividadAgua, 3));
  Serial.println(" mS/cm");

  Serial.print("Presion: ");
  Serial.print(formato(presion, 2));
  Serial.println(" hPa");

  Serial.print("Voltaje PH: ");
  Serial.print(formato(voltajePH, 3));
  Serial.println(" V");

  Serial.print("Voltaje TDS: ");
  Serial.print(formato(voltajeTDS, 3));
  Serial.println(" V");

  Serial.print("Voltaje OD: ");
  Serial.print(formato(voltajeOD * 1000.0f, 1));
  Serial.println(" mV (sin calibrar)");

  Serial.print("Enviando LoRa: ");
  Serial.println(mensaje);

  int state = radio.transmit(mensaje);

  if (state == RADIOLIB_ERR_NONE) {
    Serial.println("TX completado");
  } else {
    Serial.print("Error TX: ");
    Serial.println(state);
  }

  delay(INTERVALO);
}
