namespace Skillora.Mvc.Models;

public class Message
{
    public int Id { get; set; }
    public int RequestId { get; set; }
    public int SenderId { get; set; }
    public string Text { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public ExchangeRequest? Request { get; set; }
    public User? Sender { get; set; }
}
