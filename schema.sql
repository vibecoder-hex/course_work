SET NAMES utf8mb4;
CREATE TABLE users (
 id INT PRIMARY KEY, name VARCHAR(100) NOT NULL
);
CREATE TABLE courses (
 id INT PRIMARY KEY, title VARCHAR(120) NOT NULL
);
CREATE TABLE enrollments (
 course_id INT NOT NULL, user_id INT NOT NULL, role ENUM('student','teacher') NOT NULL,
 active BOOLEAN NOT NULL DEFAULT TRUE, PRIMARY KEY(course_id,user_id),
 FOREIGN KEY(course_id) REFERENCES courses(id), FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE TABLE conversations (
 id INT AUTO_INCREMENT PRIMARY KEY, course_id INT NOT NULL, a INT NOT NULL, b INT NOT NULL,
 last_seq INT NOT NULL DEFAULT 0, CHECK(a<b), UNIQUE(course_id,a,b),
 FOREIGN KEY(course_id,a) REFERENCES enrollments(course_id,user_id),
 FOREIGN KEY(course_id,b) REFERENCES enrollments(course_id,user_id)
);
CREATE TABLE conversation_members (
 conversation_id INT NOT NULL, user_id INT NOT NULL, last_read_seq INT NOT NULL DEFAULT 0,
 PRIMARY KEY(conversation_id,user_id), FOREIGN KEY(conversation_id) REFERENCES conversations(id),
 FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE TABLE messages (
 conversation_id INT NOT NULL, seq INT NOT NULL, sender_id INT NOT NULL,
 body VARCHAR(2000) NOT NULL, request_id CHAR(36) NOT NULL, created_at TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY(conversation_id,seq), UNIQUE(conversation_id,sender_id,request_id),
 FOREIGN KEY(conversation_id,sender_id) REFERENCES conversation_members(conversation_id,user_id)
);
INSERT INTO users VALUES (1,'Анна Белова'),(2,'Илья Соколов'),(3,'Мария Волкова');
INSERT INTO courses VALUES (1,'Базы данных'),(2,'Веб-программирование');
INSERT INTO enrollments(course_id,user_id,role) VALUES
 (1,1,'teacher'),(2,1,'teacher'),(1,2,'student'),(2,2,'student'),(1,3,'student');
