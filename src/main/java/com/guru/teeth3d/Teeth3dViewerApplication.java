package com.guru.teeth3d;

import com.guru.teeth3d.config.StorageProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;

@SpringBootApplication
@EnableConfigurationProperties(StorageProperties.class)
public class Teeth3dViewerApplication {

	public static void main(String[] args) {
		SpringApplication.run(Teeth3dViewerApplication.class, args);
	}
}
