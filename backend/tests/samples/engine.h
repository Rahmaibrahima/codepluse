#pragma once
#include <vector>
#include <string>
class Wheel {};
class Engine {
public:
    Engine(int hp);
    virtual ~Engine() {}
    virtual void start() = 0;
    int power() const { return hp_; }
private:
    int hp_;
};
class Car : public Engine {
public:
    Car(Wheel* w, int hp);
    void start() override;
    void drive(int speed);
private:
    Wheel* wheel_;
    std::vector<Wheel> spares_;
    Engine engine_;
    static const int MAX = 200;
};
