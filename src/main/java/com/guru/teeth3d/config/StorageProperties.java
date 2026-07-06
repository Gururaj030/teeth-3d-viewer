package com.guru.teeth3d.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Binds the {@code storage.*} properties from application.properties.
 */
@ConfigurationProperties(prefix = "storage")
public class StorageProperties {

	/** Directory on disk where uploaded scan files are written. */
	private String location = "./data/uploads";

	public String getLocation() {
		return location;
	}

	public void setLocation(String location) {
		this.location = location;
	}
}
