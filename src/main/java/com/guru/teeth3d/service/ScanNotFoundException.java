package com.guru.teeth3d.service;

/** Thrown when a scan id does not exist. */
public class ScanNotFoundException extends RuntimeException {

	public ScanNotFoundException(Long id) {
		super("No scan found with id " + id);
	}
}
