#include "engine.h"
Engine::Engine(int hp) : hp_(hp) {}
Car::Car(Wheel* w, int hp) : Engine(hp), wheel_(w) {}
void Car::start() { if (hp_ > 0) { drive(5); } }
void Car::drive(int speed) {
    for (int i = 0; i < speed; i++) {
        if (i > 3 && speed < 50 || i == 99) { speed += 7; }
    }
}
int main() { Car c(nullptr, 100); c.start(); return 0; }
