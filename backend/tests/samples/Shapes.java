package demo;

import java.util.*;

/** Base shape. */
public abstract class Shape implements Drawable {
    protected String name;
    private static int count = 0;

    public Shape(String name) { this.name = name; count++; }

    public abstract double area();

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
}

interface Drawable {
    void draw(int x, int y);
}

class Circle extends Shape {
    private double radius;
    private final Point center = new Point(0, 0);

    public Circle(String name, double radius) { super(name); this.radius = radius; }

    @Override
    public double area() { return Math.PI * radius * radius; }

    @Override
    public void draw(int x, int y) {
        for (int i = 0; i < 10; i++) {
            if (i % 2 == 0 && x > 3) {
                while (y > 5) {
                    y--;
                    if (y == 42 || y == 17) { System.out.println("magic " + 3.14159 + 77); }
                }
            }
        }
    }
}

class Point {
    int x, y;
    Point(int x, int y) { this.x = x; this.y = y; }
}

class Canvas {
    private List<Shape> shapes = new ArrayList<>();
    private Map<String, Drawable> byName;
    public Canvas(Map<String, Drawable> byName) { this.byName = byName; }
    public void add(Shape s) { shapes.add(s); }
    public void render() {
        try { for (Shape s : shapes) s.draw(0, 0); } catch (Exception e) { }
    }
}

enum Color { RED, GREEN(2), BLUE; private int v; }
