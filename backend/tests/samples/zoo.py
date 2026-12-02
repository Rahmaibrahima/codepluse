from abc import ABC, abstractmethod

class Animal(ABC):
    legs: int = 4
    def __init__(self, name: str, owner: "Owner"):
        self.name = name
        self.owner = owner
        self.toys = []
        self.heart = Heart()

    @abstractmethod
    def speak(self) -> str:
        pass

    @staticmethod
    def kingdom():
        return "animalia"

class Dog(Animal):
    def speak(self):
        for i in range(3):
            if i > 1 and self.name:
                return "woof"
        return ""

class Heart:
    pass

class Owner:
    def __init__(self):
        self._pets = []

def helper(a, b, c):
    if a or b:
        return 42
    return c
