using System;
using System.Collections.Generic;
namespace Shop
{
    public interface IPayment { void Pay(decimal amount); }
    public class Order : BaseEntity, IPayment
    {
        public List<OrderLine> Lines { get; set; } = new List<OrderLine>();
        private Customer _customer;
        public string Status { get; private set; }
        public Order(Customer customer) { _customer = customer; }
        public decimal Total() { decimal t = 0; foreach (var l in Lines) { if (l.Qty > 0) t += l.Price * l.Qty; } return t > 1000 ? t * 0.9m : t; }
        public void Pay(decimal amount) => Console.WriteLine(amount);
    }
    public class OrderLine { public decimal Price; public int Qty; }
    public class Customer { public string Name { get; set; } }
    public abstract class BaseEntity { public int Id { get; set; } }
}
