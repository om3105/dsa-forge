import java.util.*;

class MinStack {

  Deque<Integer> values = new ArrayDeque<>();
  Deque<Integer> mins = new ArrayDeque<>();

  public MinStack() {}

  public void push(int val) {
    values.push(val);
    mins.push(mins.isEmpty() ? val : Math.min(mins.peek(), val));
  }

  public void pop() {
    values.pop();
    mins.pop();
  }

  public int top() {
    return values.peek();
  }

  public int getMin() {
    return mins.peek();
  }
}
